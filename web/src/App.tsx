import { useEffect, useState } from 'react';
import { network } from './config.ts';
import { Demo } from './demo/Demo.tsx';
import { useSandbox } from './demo/useSandbox.ts';
import { Developers } from './pages/Developers.tsx';
import { Record } from './pages/Record.tsx';

const PAGES = [
  ['demo', 'Demo'],
  ['developers', 'Add the check'],
  ['record', 'Recorded run'],
] as const;
type Page = (typeof PAGES)[number][0];

function pageFromHash(): Page {
  const asked = window.location.hash.slice(1);
  return PAGES.find(([id]) => id === asked)?.[0] ?? 'demo';
}

export function App() {
  const [page, setPage] = useState<Page>(pageFromHash);
  // The address bar, links and the back button all change the page.
  useEffect(() => {
    const follow = () => setPage(pageFromHash());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  // Kept here so that switching pages does not lose a running action.
  const demo = useSandbox();
  return (
    <main>
      <header className="top">
        <div>
          <h1>
            <span aria-hidden="true">⚠</span> Recall Notice
          </h1>
          <p>One warning, and apps that listen stop calling the broken contract.</p>
        </div>
        <span className="net">Stellar {network.name} · no real money</span>
      </header>
      <nav>
        {PAGES.map(([id, label]) => (
          <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      {page === 'demo' && <Demo demo={demo} />}
      {page === 'developers' && <Developers />}
      {page === 'record' && <Record />}
    </main>
  );
}
