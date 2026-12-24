// Small pure functions behind the page, kept apart so they can be tested.
import type { Notice, Verdict } from '../chain/contracts.ts';
import { DAY_SECONDS } from '../chain/network.ts';

export type RecallState = 'pending' | 'confirmed' | 'lapsed';

export function recallState(notice: Notice, now: number): RecallState {
  if (notice.lapses_at == null) return 'confirmed';
  return now < Number(notice.lapses_at) ? 'pending' : 'lapsed';
}

/** What a chain snapshot taken a few seconds ago means now: a recall may have lapsed since. */
export function liveVerdict(verdict: Verdict, now: number): Verdict {
  if (verdict.tag === 'Recalled' && recallState(verdict.values[0], now) === 'lapsed') {
    return { tag: 'Safe', values: undefined };
  }
  return verdict;
}

export function countdown(seconds: number): string {
  const left = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(left / 3600);
  const minutes = Math.floor((left % 3600) / 60);
  const rest = String(left % 60).padStart(2, '0');
  return hours ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}:${rest}`;
}

export function windowLabel(seconds: number): string {
  if (seconds === DAY_SECONDS) return '24 hours';
  if (seconds % 3600 === 0) return `${seconds / 3600} hours`;
  if (seconds % 60 === 0) return `${seconds / 60} minute${seconds === 60 ? '' : 's'}`;
  return `${seconds} seconds`;
}

/** Stroops as XLM, without trailing zeros. */
export function xlm(stroops: bigint): string {
  const whole = stroops / 10_000_000n;
  const fraction = String(stroops % 10_000_000n)
    .padStart(7, '0')
    .replace(/0+$/, '')
    .slice(0, 2);
  return `${whole.toLocaleString('en-US')}${fraction ? `.${fraction}` : ''} XLM`;
}

export function short(id: string): string {
  return id.length > 12 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id;
}

/** A name for an address when the page knows one, otherwise the shortened address. */
export function nameOf(address: string, names: Record<string, string>): string {
  return names[address] ?? short(address);
}

/** Splits what someone typed into account addresses, and says which pieces are not ones. */
export function parseReporters(text: string): { addresses: string[]; wrong: string[] } {
  const pieces = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  return {
    addresses: pieces.filter((piece) => /^[GC][A-Z2-7]{55}$/.test(piece)),
    wrong: pieces.filter((piece) => !/^[GC][A-Z2-7]{55}$/.test(piece)),
  };
}

export function isContractId(text: string): boolean {
  return /^C[A-Z2-7]{55}$/.test(text.trim());
}

export function isCodeHash(text: string): boolean {
  return /^[0-9a-f]{64}$/i.test(text.trim());
}
