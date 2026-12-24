import { describe, expect, it } from 'vitest';
import type { Notice, Verdict } from '../src/chain/contracts.ts';
import {
  countdown,
  isCodeHash,
  isContractId,
  liveVerdict,
  nameOf,
  parseReporters,
  recallState,
  short,
  windowLabel,
  xlm,
} from '../src/ui/logic.ts';

const ACCOUNT = `G${'A'.repeat(55)}`;
const CONTRACT = `C${'B'.repeat(55)}`;

function notice(over: Partial<Notice> = {}): Notice {
  return {
    code_hash: new Uint8Array(32),
    reason: 'broken',
    filed_by: ACCOUNT,
    filed_at: 1000n,
    confirmed_by: null,
    lapses_at: 1000n + 86_400n,
    ...over,
  };
}

describe('recallState', () => {
  it('counts an unconfirmed recall for exactly its window', () => {
    expect(recallState(notice(), 1000 + 86_399)).toBe('pending');
    expect(recallState(notice(), 1000 + 86_400)).toBe('lapsed');
  });

  it('treats a missing lapse time, null or undefined, as confirmed for good', () => {
    // The SDK decodes an absent value as null.
    expect(recallState(notice({ lapses_at: null }), 1e12)).toBe('confirmed');
    expect(recallState(notice({ lapses_at: undefined }), 1e12)).toBe('confirmed');
  });
});

describe('liveVerdict', () => {
  const recalled: Verdict = { tag: 'Recalled', values: [notice()] };

  it('turns a lapsed recall into safe without asking the network again', () => {
    expect(liveVerdict(recalled, 2000).tag).toBe('Recalled');
    expect(liveVerdict(recalled, 1000 + 86_400).tag).toBe('Safe');
  });

  it('keeps a confirmed one', () => {
    const confirmed: Verdict = { tag: 'Recalled', values: [notice({ lapses_at: null })] };
    expect(liveVerdict(confirmed, 1e12).tag).toBe('Recalled');
  });
});

describe('formatting', () => {
  it('counts down', () => {
    expect(countdown(179.2)).toBe('3:00');
    expect(countdown(59)).toBe('0:59');
    expect(countdown(-5)).toBe('0:00');
    expect(countdown(86_400)).toBe('24h 00m');
  });

  it('names the window', () => {
    expect(windowLabel(86_400)).toBe('24 hours');
    expect(windowLabel(60)).toBe('1 minute');
    expect(windowLabel(180)).toBe('3 minutes');
    expect(windowLabel(7200)).toBe('2 hours');
    expect(windowLabel(90)).toBe('90 seconds');
  });

  it('writes stroops as XLM', () => {
    expect(xlm(1_000_000_000n)).toBe('100 XLM');
    expect(xlm(99_994_123_456n)).toBe('9,999.41 XLM');
    expect(xlm(5_000_000n)).toBe('0.5 XLM');
    expect(xlm(0n)).toBe('0 XLM');
  });

  it('shortens ids and prefers a known name', () => {
    expect(short(CONTRACT)).toBe('CBBB…BBBB');
    expect(short('short')).toBe('short');
    expect(nameOf(ACCOUNT, { [ACCOUNT]: 'Ana' })).toBe('Ana');
    expect(nameOf(ACCOUNT, {})).toBe('GAAA…AAAA');
  });
});

describe('input checks', () => {
  it('splits reporter addresses and reports the ones that are not', () => {
    expect(parseReporters(`${ACCOUNT}, ${ACCOUNT}\n ${CONTRACT}  nonsense`)).toEqual({
      addresses: [ACCOUNT, CONTRACT],
      wrong: ['nonsense'],
    });
    expect(parseReporters('  ')).toEqual({ addresses: [], wrong: [] });
  });

  it('recognises contract ids and code hashes', () => {
    expect(isContractId(` ${CONTRACT} `)).toBe(true);
    expect(isContractId(ACCOUNT)).toBe(false);
    expect(isCodeHash('ab'.repeat(32))).toBe(true);
    expect(isCodeHash('ab'.repeat(31))).toBe(false);
  });
});
