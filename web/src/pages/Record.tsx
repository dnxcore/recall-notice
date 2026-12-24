import { deployment, evidence, network } from '../config.ts';
import { Explorer } from '../ui/bits.tsx';

const PARTS = [
  ['recallList', 'Recall list'],
  ['savings', 'Savings app'],
  ['vaultBroken', 'Vault v1 (broken)'],
  ['vaultFixed', 'Vault v2 (fixed)'],
  ['vaultTagged', 'Tagged vault'],
  ['release', 'Vault publisher'],
] as const;

export function Record() {
  if (!evidence) {
    return (
      <section className="panel wide">
        There is no recorded run on the {network.name} network.
      </section>
    );
  }
  return (
    <section className="panel wide">
      <h2>A recorded run on {network.name}</h2>
      <p className="hint">
        Made by <code>npm run story</code> on {evidence.recordedAt.slice(0, 10)}. Check it all again
        with <code>npm run verify</code>.
      </p>
      <h3>Contracts (24-hour rule)</h3>
      <table>
        <tbody>
          {PARTS.map(([key, label]) => (
            <tr key={key}>
              <th>{label}</th>
              <td>
                <Explorer
                  kind="contract"
                  id={deployment.reference[key]}
                  label={deployment.reference[key]}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Transactions</h3>
      <table>
        <tbody>
          {evidence.steps.map((step, index) => (
            <tr key={index}>
              <td>
                <span className={`chip chip-${step.outcome.toLowerCase()}`}>{step.outcome}</span>
              </td>
              <td>
                {step.what}
                {step.world === 'shortClock' && (
                  <span className="hint"> (60-second demo list)</span>
                )}
              </td>
              <td>
                {step.tx ? (
                  <Explorer kind="tx" id={step.tx} />
                ) : (
                  <span className="hint">not sent</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
