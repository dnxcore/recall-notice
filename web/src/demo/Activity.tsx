import type { Activity as Entry } from '../session.ts';
import { Explorer } from '../ui/bits.tsx';

export function Activity({ log }: { log: Entry[] }) {
  return (
    <section className="panel wide" aria-labelledby="activity-title">
      <h2 id="activity-title">What happened</h2>
      {log.length === 0 && <p className="hint">Nothing yet. Try a deposit.</p>}
      <ol className="activity">
        {log.map((entry) => (
          <li key={entry.at + entry.text} className={entry.tone}>
            <time>{new Date(entry.at).toLocaleTimeString()}</time>
            <span>{entry.text}</span>
            {entry.hash ? (
              <Explorer kind="tx" id={entry.hash} />
            ) : (
              <span className="hint">not sent</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
