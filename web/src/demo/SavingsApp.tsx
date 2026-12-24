import { deployment, network } from '../config.ts';
import { signer } from '../session.ts';
import { Explorer } from '../ui/bits.tsx';
import { countdown, liveVerdict, nameOf, short, xlm } from '../ui/logic.ts';
import { VAULTS, type VaultName } from './chainState.ts';
import { DEPOSIT, type Line, type SandboxHandle } from './useSandbox.ts';

const ABOUT: Record<VaultName, { title: string; blurb: string }> = {
  vaultBroken: {
    title: 'Vault v1',
    blurb: 'Deliberately broken: anyone can withdraw your savings.',
  },
  vaultFixed: { title: 'Vault v2', blurb: 'The fixed code.' },
  vaultTagged: { title: 'Tagged vault', blurb: 'Takes its code from a shared tag (CAP-85).' },
};

export function versionOf(codeHash: string): string {
  if (codeHash === deployment.code.vaultBroken) return 'v1 code';
  if (codeHash === deployment.code.vaultFixed) return 'v2 code';
  return '';
}

export function Outcome({ line }: { line: Line | undefined }) {
  if (!line) return null;
  return (
    <p className={`outcome ${line.tone}`} role="status">
      {line.text} {line.hash && <Explorer kind="tx" id={line.hash} label="transaction" />}
    </p>
  );
}

export function SavingsApp({ demo, now }: { demo: SandboxHandle; now: number }) {
  const { sandbox, chain, busy, lines, names } = demo;
  if (!sandbox || !chain) return <section className="panel">Reading the contracts…</section>;
  const { world, keys, wallet } = sandbox;
  const reporters = [
    signer(keys, 'reporterAna').address,
    signer(keys, 'reporterBen').address,
    ...(wallet ? [wallet] : []),
  ];

  return (
    <section className="panel" aria-labelledby="app-title">
      <h2 id="app-title">The savings app</h2>
      <p className="hint">
        Before every deposit it makes one call: <code>check(vault, my reporters)</code>.
      </p>

      <fieldset className="listening" disabled={!!busy}>
        <legend>This app listens to</legend>
        {reporters.map((address) => (
          <label key={address}>
            <input
              type="checkbox"
              checked={chain.listening.includes(address)}
              onChange={(event) =>
                void demo.listenTo(
                  event.target.checked
                    ? [...chain.listening, address]
                    : chain.listening.filter((other) => other !== address),
                )
              }
            />
            {nameOf(address, names())}
          </label>
        ))}
        <span className="saver">
          Saver's wallet: {xlm(chain.balances[signer(keys, 'saver').address] ?? 0n)}
        </span>
      </fieldset>
      <Outcome line={lines.listening} />

      {VAULTS.map((name) => {
        const vault = chain.vaults[name];
        const verdict = liveVerdict(vault.verdict, now);
        const notice = verdict.tag === 'Recalled' ? verdict.values[0] : undefined;
        const version = versionOf(vault.codeHash);
        return (
          <article key={name} className={`vault ${notice ? 'recalled' : ''}`} data-testid={name}>
            <header>
              <div>
                <h3>{ABOUT[name].title}</h3>
                <p className="hint">{ABOUT[name].blurb}</p>
              </div>
              <span className={`chip ${notice ? 'chip-bad' : 'chip-good'}`} data-testid="verdict">
                {notice ? 'RECALLED' : 'SAFE'}
              </span>
            </header>
            <dl>
              <div>
                <dt>Contract</dt>
                <dd>
                  <Explorer kind="contract" id={world[name]} />
                </dd>
              </div>
              <div>
                <dt>Code hash</dt>
                <dd>
                  <code title={vault.codeHash}>{short(vault.codeHash)}</code> {version}
                </dd>
              </div>
              <div>
                <dt>Saved here</dt>
                <dd data-testid="saved">{xlm(vault.saved)}</dd>
              </div>
            </dl>
            {notice && (
              <p className="why">
                “{notice.reason}” Filed by {nameOf(notice.filed_by, names())}
                {notice.confirmed_by
                  ? `, confirmed by ${nameOf(notice.confirmed_by, names())}. It stays.`
                  : `, unconfirmed: lapses in ${countdown(Number(notice.lapses_at) - now)}.`}
              </p>
            )}
            <div className="actions">
              <button disabled={!!busy} onClick={() => void demo.deposit(name)}>
                Deposit {xlm(DEPOSIT)}
              </button>
              <button
                className="quiet"
                disabled={!!busy || vault.saved === 0n}
                title="A stranger calls withdraw with the saver as owner"
                onClick={() => void demo.steal(name)}
              >
                Try to steal it
              </button>
              {name === 'vaultTagged' &&
                (['vaultBroken', 'vaultFixed'] as const).map((target) => (
                  <button
                    key={target}
                    className="quiet"
                    disabled={!!busy || chain.tag === deployment.code[target]}
                    onClick={() => void demo.moveTag(target)}
                  >
                    Move tag to {target === 'vaultBroken' ? 'v1' : 'v2'}
                  </button>
                ))}
            </div>
            <Outcome line={lines[name]} />
          </article>
        );
      })}
      <p className="hint">All amounts are {network.name} XLM, which has no value.</p>
    </section>
  );
}
