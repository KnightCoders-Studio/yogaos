/**
 * Text helpers of the voice layer (pure, unit-tested).
 *
 * - `toSpeakable`: Leo's markdown reply -> plain text a voice can read (no markdown, tables, links,
 *   code or ids spelled out), rupee amounts as "... rupaye", length-capped at a sentence boundary.
 * - `splitSentences`: chunks for speechSynthesis (long utterances get cut on some platforms).
 * - `nonEchoWords` / `stripEcho`: the browser engine's self-echo guard (Leo's own voice coming back
 *   through the microphone must not count as the user talking).
 */

export const REPLY_CHARS = 1500;

const SENTENCE_END = /([.!?।]+)(\s+|$)/g;

/** Spoken word for an amount in each currency (ISO code). INR is always handled ("rupaye"). */
const CURRENCY_WORDS: Record<string, { word: string; symbols: string[] }> = {
  USD: { word: 'dollars', symbols: ['US$', '$'] },
  EUR: { word: 'euros', symbols: ['€'] },
  GBP: { word: 'pounds', symbols: ['£'] },
  AED: { word: 'dirhams', symbols: ['AED', 'د.إ'] },
  SGD: { word: 'Singapore dollars', symbols: ['S$', 'SGD'] },
  AUD: { word: 'Australian dollars', symbols: ['A$', 'AU$'] },
  CAD: { word: 'Canadian dollars', symbols: ['CA$', 'C$'] },
  JPY: { word: 'yen', symbols: ['¥', '円'] },
  NPR: { word: 'Nepali rupees', symbols: ['NPRs'] },
  LKR: { word: 'Sri Lankan rupees', symbols: [] },
  BDT: { word: 'taka', symbols: ['৳'] },
};

let speechCurrency = 'INR';

/** The organization's currency for spoken amounts (the voice hook sets it from `useMe().org.currency`). */
export function setSpeechCurrency(code: string | null | undefined): void {
  const c = String(code || '').trim().toUpperCase();
  speechCurrency = /^[A-Z]{3}$/.test(c) ? c : 'INR';
}

export function getSpeechCurrency(): string {
  return speechCurrency;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "$1,250" / "USD 1,250" -> "1,250 dollars" for a non-INR organization currency. */
function speakCurrency(text: string, currency: string): string {
  if (!currency || currency === 'INR') return text;
  const known = CURRENCY_WORDS[currency];
  const word = known?.word ?? currency;
  // longest first, so "US$" wins over "$"
  const symbols = [...(known?.symbols ?? []), currency].sort((a, b) => b.length - a.length).map(escapeRe);
  const re = new RegExp(`(?:${symbols.join('|')})\\s?(\\d[\\d,]*(?:\\.\\d+)?)`, 'g');
  return text.replace(re, `$1 ${word}`);
}

/**
 * Plain speakable text from a markdown reply, at most `maxChars` (cut at a sentence end).
 * `currency` (ISO code) names the organization's money, default from `setSpeechCurrency`.
 */
export function toSpeakable(markdown: string, maxChars = REPLY_CHARS, currency: string = speechCurrency): string {
  let t = String(markdown || '');
  t = t.replace(/```[\s\S]*?```/g, ' ');
  t = t.replace(/<[^>]+>/g, ' ');
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  t = t.replace(/https?:\/\/\S+/g, ' ');
  t = t.replace(/`([^`]*)`/g, '$1');

  const lines = t.split(/\r?\n/).map((raw) => {
    let line = raw.trim();
    if (!line) return '';
    // table separator rows
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line)) return '';
    if (line.startsWith('|')) {
      const cells = line
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      line = cells.join(', ');
    }
    line = line.replace(/^#{1,6}\s+/, '');
    line = line.replace(/^>\s?/, '');
    line = line.replace(/^([-*+•]|\d+[.)])\s+/, '');
    line = line.replace(/^-{3,}$|^\*{3,}$|^_{3,}$/, '');
    if (line && !/[.!?।:,;]$/.test(line)) line += '.';
    return line;
  });
  t = lines.filter(Boolean).join(' ');

  t = t.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1');
  t = t.replace(/(^|\s)\*([^*\s][^*]*)\*(?=\s|[.,!?]|$)/g, '$1$2').replace(/(^|\s)_([^_\s][^_]*)_(?=\s|[.,!?]|$)/g, '$1$2');
  // card summaries separate their facts with " | " ("Create task | Project Hotel | Due 12 Dec"): a spoken pause
  t = t.replace(/\s+\|\s+/g, ', ');
  t = t.replace(/[*#~|]/g, ' ');
  // ₹1,25,000 / Rs. 500 / INR 500 -> "1,25,000 rupaye"
  t = t.replace(/(?:₹|\bRs\.?|\bINR)\s?(\d[\d,]*(?:\.\d+)?)/gi, '$1 rupaye');
  // the organization's own currency (useMe().org.currency), e.g. $1,250 / USD 1,250 -> "1,250 dollars"
  t = speakCurrency(t, currency);
  t = t.replace(/\s+([.,!?;:])/g, '$1').replace(/([.!?])\1+/g, '$1');
  t = t.replace(/\s{2,}/g, ' ').trim();
  return truncateAtSentence(t, maxChars);
}

/** Cut at the last sentence end within `max` (or the last space), adding an ellipsis when cut. */
export function truncateAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  let cut = -1;
  SENTENCE_END.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SENTENCE_END.exec(head))) cut = m.index + m[1].length;
  if (cut < max * 0.4) {
    const sp = head.lastIndexOf(' ');
    cut = sp > max * 0.4 ? sp : max;
    return `${head.slice(0, cut).trim()}…`;
  }
  return head.slice(0, cut).trim();
}

/** Sentence chunks of at most `maxLen` characters (long sentences split at commas / spaces). */
export function splitSentences(text: string, maxLen = 180): string[] {
  const out: string[] = [];
  const parts = String(text || '')
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of parts) {
    if (p.length <= maxLen) {
      out.push(p);
      continue;
    }
    let rest = p;
    while (rest.length > maxLen) {
      let cut = rest.lastIndexOf(', ', maxLen);
      if (cut < maxLen * 0.4) cut = rest.lastIndexOf(' ', maxLen);
      if (cut < maxLen * 0.4) cut = maxLen;
      out.push(rest.slice(0, cut + (rest[cut] === ',' ? 1 : 0)).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

/** Lower-case word tokens (any script), punctuation removed. */
export function words(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function fuzzyIn(word: string, spoken: Set<string>, spokenList: string[]): boolean {
  if (spoken.has(word)) return true;
  if (word.length < 4) return false;
  return spokenList.some((s) => s.length >= 3 && (editDistanceAtMostOne(word, s) || s.startsWith(word) || word.startsWith(s)));
}

/**
 * Words of `heard` that are NOT (fuzzily) part of what Leo is saying / just said. Recognition of Leo's
 * own voice comes back as words of `spoken`; anything else is likely the user.
 */
export function nonEchoWords(heard: string, spoken: string): string[] {
  const spokenList = words(spoken);
  const set = new Set(spokenList);
  return words(heard).filter((w) => !fuzzyIn(w, set, spokenList));
}

/** Drop the leading run of echo words from an utterance that started while Leo was speaking. */
export function stripEcho(heard: string, spoken: string): string {
  if (!spoken.trim()) return heard.trim();
  const spokenList = words(spoken);
  const set = new Set(spokenList);
  const tokens = String(heard || '').trim().split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < tokens.length) {
    const w = words(tokens[i])[0];
    if (w && !fuzzyIn(w, set, spokenList)) break;
    i++;
  }
  return tokens.slice(i).join(' ');
}
