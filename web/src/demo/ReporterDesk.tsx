import { useState, type FormEvent } from 'react';
import type { Notice } from '../chain/contracts.ts';
import { deployment } from '../config.ts';
import { signer } from '../session.ts';
import { countdown, isCodeHash, nameOf, recallState, short, xlm } from '../ui/logic.ts';
import { Outcome, versionOf } from './SavingsApp.tsx';
import type { Actor, SandboxHandle } from './useSandbox.ts';

export function ReporterDesk({ demo, now }: { demo: SandboxHandle; now: number }) {
  const { sandbox, chain, busy, lines, names } = demo;
  const [actor, setActor] = useState<Actor>('reporterAna');
  const [target, setTarget] = useState(deployment.code.vaultBroken);
  const [pasted, setPasted] = useState('');
  const [reason, setReason] = useState('withdraw does not require the owner to sign');
  if (!sandbox || !chain) return <section className="panel">Reading the recall list…</section>;
  const { keys, wallet, watched, world } = sandbox;
  const addressOf = (who: Actor) => (who === 'wallet' ? wallet! : signer(keys, who).address);
  const actors: Actor[] = ['reporterAna', 'reporterBen', ...(wallet ? (['wallet'] as const) : [])];
  const me = addressOf(actor);
  const codeHash = target === 'other' ? pasted.trim().toLowerCase() : target;
  const bond = xlm(BigInt(world.bond));

  function submit(event: FormEvent) {
    event.preventDefault();
    void demo.file(actor, codeHash, reason.trim());
  }

  const listed = watched
    .map((hash) => [hash, chain.recalls[hash]] as const)
    .filter((entry): entry is readonly [string, Notice] => !!entry[1])
    .sort((a, b) => Number(b[1].filed_at - a[1].filed_at));

  return (
    <section className="panel" aria-labelledby="desk-title">
      <h2 id="desk-title">The reporter desk</h2>
      <p className="hint">
        Admitted reporters file and confirm. In this sandbox you play both of them.
      </p>

      <div className="actors" role="radiogroup" aria-label="Acting as">
        <span>Acting as</span>
        {actors.map((who) => (
          <button
            key={who}
            type="button"
            role="radio"
            aria-checked={actor === who}
            className={actor === who ? 'on' : 'quiet'}
            onClick={() => setActor(who)}
          >
            {nameOf(addressOf(who), names())}
          </button>
        ))}
        {!wallet && (
          <button
            type="button"
            className="link"
            disabled={!!busy}
            onClick={() => void demo.useWallet()}
          >
            Add your Freighter wallet
          </button>
        )}
        <span className="saver">Balance: {xlm(chain.balances[me] ?? 0n)}</span>
      </div>

      <form onSubmit={submit} className="file">
        <label>
          Code to recall
          <select value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value={deployment.code.vaultBroken}>
              Vault v1's code ({short(deployment.code.vaultBroken)})
            </option>
            <option value={deployment.code.vaultFixed}>
              Vault v2's code ({short(deployment.code.vaultFixed)})
            </option>
            <option value="other">Another code hash…</option>
          </select>
        </label>
        {target === 'other' && (
          <label>
            Code hash (64 hex characters)
            <input value={pasted} onChange={(event) => setPasted(event.target.value)} />
          </label>
        )}
        <label>
          What is wrong
          <input
            value={reason}
            maxLength={200}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className="recall"
          disabled={!!busy || !reason.trim() || !isCodeHash(codeHash)}
        >
          File recall (locks {bond})
        </button>
      </form>
      <Outcome line={lines.desk} />

      <h3>On the list</h3>
      {listed.length === 0 && <p className="hint">No recalls yet.</p>}
      {listed.map(([hash, notice]) => {
        const state = recallState(notice, now);
        const filer = nameOf(notice.filed_by, names());
        return (
          <article
            key={hash}
            className={`notice ${state}`}
            data-testid={`notice-${versionOf(hash) || 'other'}`}
          >
            <header>
              <strong>
                <code title={hash}>{short(hash)}</code> {versionOf(hash)}
              </strong>
              <span className={`chip chip-${state}`} data-testid="state">
                {state === 'pending'
                  ? `UNCONFIRMED · ${countdown(Number(notice.lapses_at) - now)}`
                  : state === 'confirmed'
                    ? 'CONFIRMED'
                    : 'LAPSED'}
              </span>
            </header>
            <p>“{notice.reason}”</p>
            <p className="hint">
              Filed by {filer}
              {notice.confirmed_by &&
                `, confirmed by ${nameOf(notice.confirmed_by, names())}`}.{' '}
              <span data-testid="bond">
                {state === 'pending' && `Bond of ${bond} is locked.`}
                {state === 'confirmed' && `Bond returned to ${filer}.`}
                {state === 'lapsed' && `${filer} lost the ${bond} bond: it stays locked for good.`}
              </span>
            </p>
            {state === 'pending' && notice.filed_by !== me && (
              <button disabled={!!busy} onClick={() => void demo.confirm(actor, hash)}>
                Confirm as {nameOf(me, names())}
              </button>
            )}
            {state === 'pending' && notice.filed_by === me && (
              <p className="hint">
                A second reporter has to confirm. Switch who you are acting as.
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
