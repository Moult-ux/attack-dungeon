/**
 * Choices kept between visits for « L'Arène du Cimetière »: the difficulty and the record (best wave reached) per
 * difficulty. localStorage only, always inside try/catch (refused storage = remembered for this page only).
 * Read by src/zombies (rules) and src/ui (title screen, end card). Owned by core.
 */
import type { ArenaDifficulty } from './types';

export const DIFFICULTIES: readonly { key: ArenaDifficulty; name: string; line: string }[] = [
  { key: 'facile', name: 'Facile', line: 'Plus de cœurs, des zombies plus lents.' },
  { key: 'normal', name: 'Normal', line: 'Cinq cœurs, comme la nuit.' },
  { key: 'difficile', name: 'Difficile', line: 'Moins de cœurs, des zombies plus nombreux.' },
];

const KEY_DIFF = 'cite-perchee:arene-difficulte';
const KEY_RECORD = 'cite-perchee:arene-record';
const isDiff = (k: unknown): k is ArenaDifficulty => k === 'facile' || k === 'normal' || k === 'difficile';

let difficulty: ArenaDifficulty | null = null;
let records: Partial<Record<ArenaDifficulty, number>> | null = null;

export function getDifficulty(): ArenaDifficulty {
  if (difficulty) return difficulty;
  difficulty = 'normal';
  try { const q = new URLSearchParams(location.search).get('difficulte'); if (isDiff(q)) return (difficulty = q); } catch { /* ignore */ }
  try { const s = localStorage.getItem(KEY_DIFF); if (isDiff(s)) difficulty = s; } catch { /* ignore */ }
  return difficulty;
}

export function setDifficulty(d: ArenaDifficulty): void {
  if (!isDiff(d)) return;
  difficulty = d;
  try { localStorage.setItem(KEY_DIFF, d); } catch { /* ignore */ }
}

function loadRecords(): Partial<Record<ArenaDifficulty, number>> {
  if (records) return records;
  records = {};
  try {
    const raw = JSON.parse(localStorage.getItem(KEY_RECORD) ?? '{}');
    for (const d of DIFFICULTIES) { const v = raw?.[d.key]; if (Number.isFinite(v) && v > 0) records[d.key] = Math.floor(v); }
  } catch { /* ignore */ }
  return records;
}

/** Best wave reached at difficulty `d` (0 = none). */
export function getRecord(d: ArenaDifficulty): number { return loadRecords()[d] ?? 0; }

/** Remember `wave` if it beats the record at `d`. Returns true when it is a new record. */
export function submitRecord(d: ArenaDifficulty, wave: number): boolean {
  const r = loadRecords();
  if (!(wave > (r[d] ?? 0))) return false;
  r[d] = wave;
  try { localStorage.setItem(KEY_RECORD, JSON.stringify(r)); } catch { /* ignore */ }
  return true;
}
