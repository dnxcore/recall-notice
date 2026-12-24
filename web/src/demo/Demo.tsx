import { useState } from 'react';
import { DAY_SECONDS } from '../chain/network.ts';
import { network } from '../config.ts';
import { windowLabel } from '../ui/logic.ts';
import { Activity } from './Activity.tsx';
import { ReporterDesk } from './ReporterDesk.tsx';
import { SavingsApp } from './SavingsApp.tsx';
import { useNow } from './useNow.ts';
import type { SandboxHandle } from './useSandbox.ts';

const CLOCKS = [
  { value: 180, label: '3 minutes (demo clock)' },
  { value: 60, label: '1 minute (demo clock)' },
  { value: DAY_SECONDS, label: '24 hours (the real rule)' },
];

function Start({ demo }: { demo: SandboxHandle }) {
  const [clock, setClock] = useState(CLOCKS[0]!.value);
  return (
    <section className="panel start">
      <h2>Try it on {network.name}, with your own copy</h2>
      <p>
        This makes throwaway test keys in your browser, funds them from the free faucet and deploys
        a recall list, a savings app and three vaults that only you control. It takes about half a
        minute. No wallet or sign-up needed.
      </p>
      <label>
        How long should an unconfirmed recall last?
        <select value={clock} onChange={(event) => setClock(Number(event.target.value))}>
          {CLOCKS.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <button
        disabled={!!demo.busy}
        onClick={() => void demo.start(clock === DAY_SECONDS ? undefined : clock)}
      >
        {demo.busy ? `${demo.busy}…` : 'Create my sandbox'}
      </button>
      {demo.steps.length > 0 && (
        <ol className="steps">
          {demo.steps.map((step, index) => (
            <li key={index}>{step.label}</li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Demo({ demo }: { demo: SandboxHandle }) {
  const now = useNow();
  const { sandbox, busy, error } = demo;
  return (
    <>
      {error && <p className="banner bad">{error}</p>}
      {!sandbox ? (
        <Start demo={demo} />
      ) : (
        <>
          <p className={`banner ${sandbox.world.window === DAY_SECONDS ? 'plain' : 'clock'}`}>
            {sandbox.world.window === DAY_SECONDS ? (
              'This sandbox keeps the real rule: an unconfirmed recall lapses after 24 hours.'
            ) : (
              <>
                <strong>Short demo clock.</strong> Here an unconfirmed recall lapses after{' '}
                {windowLabel(sandbox.world.window)}. The real default is 24 hours.
              </>
            )}{' '}
            <button className="link" disabled={!!busy} onClick={demo.discard}>
              Start over
            </button>
          </p>
          <p className="busy" aria-live="polite">
            {busy ? `${busy}… (a few seconds)` : ' '}
          </p>
          <div className="columns">
            <SavingsApp demo={demo} now={now} />
            <ReporterDesk demo={demo} now={now} />
          </div>
          <Activity log={sandbox.log} />
        </>
      )}
    </>
  );
}
