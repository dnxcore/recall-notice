import { describe, expect, it } from 'vitest';
import { explain, isBusy, retrying, send } from '../src/chain/send.ts';
import { bytesToHex, hexToBytes } from '../src/chain/world.ts';
import testnet from '../../deployments/testnet.json' with { type: 'json' };
import evidence from '../../deployments/testnet-evidence.json' with { type: 'json' };

describe('explain', () => {
  const simulated = new Error('HostError: Error(Contract, #6)\n\nEvent log: ...');

  it('turns a contract error into a sentence, by contract', () => {
    expect(explain(simulated, 'recall list')).toContain('lapsed');
    expect(explain(new Error('Error(Contract, #2)'), 'vault')).toContain('does not hold');
    expect(explain(new Error('Error(Contract, #99)'))).toBe('The contract refused (error 99).');
  });

  it('reads the plain objects the RPC client throws', () => {
    expect(explain({ code: -32600, message: 'start is before oldest ledger' })).toBe(
      'start is before oldest ledger',
    );
    expect(explain({ code: -32004, message: 'preflight queue full; retry later' })).toContain(
      'busy',
    );
  });
});

describe('retrying', () => {
  it('asks again when the server is busy, and not otherwise', async () => {
    let asked = 0;
    const answer = await retrying(async () => {
      if (++asked === 1) throw { message: 'preflight queue full; retry later' };
      return 'ok';
    });
    expect([answer, asked]).toEqual(['ok', 2]);

    let again = 0;
    await expect(
      retrying(async () => {
        again++;
        throw new Error('Error(Contract, #3)');
      }),
    ).rejects.toThrow('#3');
    expect(again).toBe(1);
    expect(isBusy(new TypeError('Failed to fetch'))).toBe(true);
  });
});

describe('send', () => {
  /** A call whose transaction ends in each status in turn. */
  function ending(...statuses: string[]) {
    let sent = 0;
    const call = async () => ({
      needsNonInvokerSigningBy: () => [],
      signAndSend: async () => {
        const status = statuses[sent]!;
        sent++;
        return {
          sendTransactionResponse: { hash: `tx${sent}` },
          getTransactionResponse: { status },
          result: 'done',
        };
      },
    });
    return { call: call as unknown as Parameters<typeof send>[0], sent: () => sent };
  }

  it('prepares a failed transaction once more, against the newer ledger', async () => {
    const lapsing = ending('FAILED', 'SUCCESS');
    await expect(send(lapsing.call)).resolves.toEqual({ hash: 'tx2', result: 'done' });

    const broken = ending('FAILED', 'FAILED', 'SUCCESS');
    await expect(send(broken.call)).rejects.toThrow('tx2');
    expect(broken.sent()).toBe(2);
  });

  it('never sends again while the first could still go through', async () => {
    const unknown = ending('NOT_FOUND', 'SUCCESS');
    await expect(send(unknown.call)).rejects.toThrow('tx1');
    expect(unknown.sent()).toBe(1);
  });
});

it('converts hex and bytes both ways', () => {
  const hex = testnet.code.vaultBroken;
  expect(bytesToHex(hexToBytes(hex))).toBe(hex);
});

describe('the recorded testnet deployment', () => {
  it('uses the real 24-hour rule and names every contract', () => {
    expect(testnet.reference.window).toBe(86_400);
    for (const key of ['recallList', 'savings', 'release', 'vaultTagged'] as const) {
      expect(testnet.reference[key]).toMatch(/^C[A-Z2-7]{55}$/);
    }
  });

  it('records refusals as real transactions', () => {
    const refused = evidence.steps.filter((step) => step.outcome === 'Refused');
    expect(refused.length).toBeGreaterThanOrEqual(3);
    for (const step of refused) expect(step.tx).toMatch(/^[0-9a-f]{64}$/);
  });
});
