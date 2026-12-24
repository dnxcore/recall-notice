import { network } from '../config.ts';
import { short } from './logic.ts';

/** A link to the block explorer, or the bare id on a network that has none. */
export function Explorer({
  kind,
  id,
  label,
}: {
  kind: 'tx' | 'contract' | 'account';
  id: string;
  label?: string;
}) {
  const text = label ?? short(id);
  if (!network.explorerUrl) return <code title={id}>{text}</code>;
  return (
    <a href={`${network.explorerUrl}/${kind}/${id}`} target="_blank" rel="noreferrer" title={id}>
      {text} ↗
    </a>
  );
}
