import { useState, type FormEvent } from 'react';
import { contractAt, type RecallList, type Verdict } from '../chain/contracts.ts';
import { explain, read } from '../chain/send.ts';
import { bytesToHex } from '../chain/world.ts';
import { deployment, network } from '../config.ts';
import { loadSandbox, signer } from '../session.ts';
import { Explorer } from '../ui/bits.tsx';
import { isContractId, nameOf, parseReporters } from '../ui/logic.ts';

const CARGO = `[dependencies.recall-check]
git = "https://github.com/dnxcore/recall-notice"`;

const RUST = `use recall_check::Verdict;

// list: the recall list you trust.
// reporters: whose recalls you obey.
match recall_check::check(&env, &list, &vault, &reporters) {
    Verdict::Safe => {
        // Call the vault.
    }
    Verdict::Recalled(notice) => {
        // Return and publish a refusal,
        // so that it shows on chain.
    }
}`;

interface Answer {
  codeHash: string;
  verdict: Verdict;
}

function CheckAnything() {
  // A visitor with a sandbox gets theirs filled in, everyone else the recorded deployment.
  const [sandbox] = useState(loadSandbox);
  const start = sandbox?.world ?? deployment.reference;
  const [list, setList] = useState(start.recallList);
  const [target, setTarget] = useState(start.vaultBroken);
  const [trusted, setTrusted] = useState(() =>
    (sandbox
      ? [signer(sandbox.keys, 'reporterAna').address, signer(sandbox.keys, 'reporterBen').address]
      : [deployment.reference.reporterAna, deployment.reference.reporterBen]
    ).join('\n'),
  );
  const [answer, setAnswer] = useState<Answer>();
  const [problem, setProblem] = useState<string>();
  const [asking, setAsking] = useState(false);

  async function ask(event: FormEvent) {
    event.preventDefault();
    setAnswer(undefined);
    setProblem(undefined);
    const { addresses, wrong } = parseReporters(trusted);
    if (!isContractId(list) || !isContractId(target)) {
      return setProblem('The list and the target are contract ids: 56 characters starting with C.');
    }
    if (wrong.length) return setProblem(`Not an address: ${wrong[0]}`);
    setAsking(true);
    try {
      const handle = await contractAt<RecallList>(network, list.trim(), deployment.code.recallList);
      const [codeHash, verdict] = await Promise.all([
        read(() => handle.code_of({ target: target.trim() })),
        read(() => handle.check({ target: target.trim(), trusted: addresses })),
      ]);
      setAnswer({
        codeHash: codeHash ? bytesToHex(codeHash) : 'none (built-in token contract)',
        verdict,
      });
    } catch (error) {
      setProblem(explain(error, 'recall list'));
    }
    setAsking(false);
  }

  return (
    <form className="panel" onSubmit={(event) => void ask(event)}>
      <h2>Check any contract</h2>
      <p className="hint">
        A read-only call: nothing is signed or sent. It starts filled in with{' '}
        {sandbox ? 'your sandbox' : 'the recorded reference deployment'}.
      </p>
      <label>
        Recall list
        <input value={list} onChange={(event) => setList(event.target.value)} />
      </label>
      <label>
        Contract you are about to use
        <input value={target} onChange={(event) => setTarget(event.target.value)} />
      </label>
      <label>
        Reporters you listen to (one address per line)
        <textarea rows={3} value={trusted} onChange={(event) => setTrusted(event.target.value)} />
      </label>
      <button type="submit" disabled={asking}>
        {asking ? 'Asking…' : 'Check'}
      </button>
      {problem && <p className="outcome bad">{problem}</p>}
      {answer && (
        <div
          className={`outcome ${answer.verdict.tag === 'Safe' ? 'good' : 'refused'}`}
          data-testid="answer"
        >
          <strong>{answer.verdict.tag === 'Safe' ? 'SAFE' : 'RECALLED'}</strong>
          <p>
            Code hash <code className="wrap">{answer.codeHash}</code>
          </p>
          {answer.verdict.tag === 'Recalled' && (
            <p>
              “{answer.verdict.values[0].reason}” Filed by{' '}
              {nameOf(answer.verdict.values[0].filed_by, {})}
              {answer.verdict.values[0].confirmed_by &&
                `, confirmed by ${nameOf(answer.verdict.values[0].confirmed_by, {})}`}
              .
            </p>
          )}
        </div>
      )}
    </form>
  );
}

export function Developers() {
  const { recallList } = deployment.reference;
  return (
    <div className="columns">
      <section className="panel">
        <h2>Add the check to your contract</h2>
        <ol className="how">
          <li>
            Add the crate (from this repository; it is not on crates.io).
            <pre>{CARGO}</pre>
          </li>
          <li>
            Ask just before you call. Store the list and your reporters like any other setting.
            <pre>{RUST}</pre>
          </li>
          <li>
            Let your app's owner change the reporters. <code>contracts/savings</code> does all three
            in full.
          </li>
        </ol>
        <p>
          Prefer to stop the whole transaction? Use <code>require_safe</code> instead. A failed
          transaction publishes no event, so the refusal will not be visible on chain.
        </p>
        <p className="hint">
          Reference list on {network.name}, with the real 24-hour rule:{' '}
          <Explorer kind="contract" id={recallList} />
        </p>
      </section>
      <CheckAnything />
    </div>
  );
}
