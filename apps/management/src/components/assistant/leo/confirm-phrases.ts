// Assistant Leo: typed (or spoken) confirmation matcher for a pending action card.
//
// Only a SHORT message made of nothing but confirmation words counts ("confirm", "haan kar do",
// "ok theek hai"). Anything carrying other content ("confirm but change the due date to Friday",
// "ok what about TN-12?") is not a confirmation and goes to the model as a normal message.
//
// Pure module: no React, no browser APIs. Ported verbatim from the hotel app (lib/needle/confirmPhrases.ts).

export type ConfirmationIntent = "confirm" | "cancel";

export interface ConfirmationMatch {
  intent: ConfirmationIntent;
  /**
   * True when the message names the act itself ("confirm", "cancel"), false for a bare yes/no word
   * ("ok", "haan", "no"). A bare word is only trusted as the direct reply to a card (and never by voice).
   */
  explicit: boolean;
}

export const MAX_CONFIRMATION_WORDS = 4;

const CONFIRM_EXPLICIT = [
  "confirm",
  "confirmed",
  "confirm it",
  "confirm this",
  "confirm karo",
  "confirm kar",
  "confirm kar do",
  "confirm kardo",
  "confirm krdo",
  "confirm kar de",
  "confirm kar dijiye",
  "confirm kijiye",
  "confirm kr",
  "confirm kr do",
  "confirm kr de",
  "confirm kro",
  "confirm kr diya",
  "confirm kar diya",
  "confirm kiya",
  "confirm kar rahe",
  "confirm kr rhe",
  "kar do confirm",
  "kr do confirm",
  "confirm hai",
  "कन्फर्म",
  "कंफर्म",
  "कन्फ़र्म",
  "कन्फर्म करो",
  "कन्फर्म कर दो",
  "कंफर्म करो",
  "कंफर्म कर दो",
];

const CONFIRM_PLAIN = [
  "yes",
  "yep",
  "yeah",
  "haan",
  "han",
  "ha",
  "haa",
  "hanji",
  "haanji",
  "ji haan",
  "ji han",
  "ok",
  "okay",
  "okey",
  "theek hai",
  "thik hai",
  "theek h",
  "theek",
  "kar do",
  "kardo",
  "krdo",
  "kr do",
  "kar de",
  "karde",
  "kar dijiye",
  "kar dena",
  "done",
  "proceed",
  "go ahead",
  "do it",
  "sure",
  "bilkul",
  "हाँ",
  "हां",
  "हा",
  "जी हाँ",
  "जी हां",
  "ठीक है",
  "ठीक",
  "कर दो",
  "कर दे",
  "कर दीजिए",
  "करदो",
  "ओके",
  "यस",
];

const CANCEL_EXPLICIT = [
  "cancel",
  "cancelled",
  "cancel it",
  "cancel this",
  "cancel karo",
  "cancel kar",
  "cancel kar do",
  "cancel kardo",
  "cancel krdo",
  "cancel kar de",
  "cancel kijiye",
  "कैंसल",
  "कैंसिल",
  "कैंसल करो",
  "कैंसल कर दो",
  "कैंसिल करो",
  "कैंसिल कर दो",
  "रद्द करो",
  "रद्द कर दो",
];

const CANCEL_PLAIN = [
  "no",
  "nope",
  "nahi",
  "nahin",
  "nhi",
  "nahi karna",
  "nahi chahiye",
  "mat karo",
  "mat kar",
  "mat kijiye",
  "mat karna",
  "rehne do",
  "rehne de",
  "rahne do",
  "rahne de",
  "rehne dijiye",
  "stop",
  "ruko",
  "chhodo",
  "chodo",
  "dont",
  "do not",
  "नहीं",
  "नही",
  "मत करो",
  "मत कर",
  "रहने दो",
  "रहने दे",
  "रुको",
  "छोड़ो",
];

// Words that add no meaning of their own around a confirm / cancel ("kro confirm kr diya", "haan bhai").
const FILLERS = ["please", "pls", "plz", "ji", "sir", "madam", "bhai", "kripya", "kro", "karo", "ab", "abhi", "jaldi", "maine", "mene", "जी", "प्लीज", "कृपया"];

type Kind = "confirm_explicit" | "confirm_plain" | "cancel_explicit" | "cancel_plain" | "filler";

// later lists override earlier ones for the same key
const PHRASES: Map<string, Kind> = (() => {
  const m = new Map<string, Kind>();
  const add = (list: string[], kind: Kind) => list.forEach((p) => m.set(p, kind));
  add(FILLERS, "filler");
  add(CONFIRM_PLAIN, "confirm_plain");
  add(CANCEL_PLAIN, "cancel_plain");
  add(CONFIRM_EXPLICIT, "confirm_explicit");
  add(CANCEL_EXPLICIT, "cancel_explicit");
  return m;
})();

const MAX_PHRASE_WORDS = Math.max(...[...PHRASES.keys()].map((p) => p.split(" ").length));

/** Lower-case, drop punctuation (ASCII, danda, quotes), collapse whitespace. */
export function normalizeReplyText(text: string): string {
  return String(text ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[‘’']/g, "")
    .replace(/[.,!?;:"()\[\]{}।॥“”\-_/\\~*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Classify a message as a pure confirmation / cancellation, or null when it is anything else.
 * The whole message must be covered by known phrases (longest match first), be at most
 * `MAX_CONFIRMATION_WORDS` words, not mix confirm with cancel, and not be a question.
 */
export function matchConfirmationPhrase(text: string): ConfirmationMatch | null {
  // A question ("confirmed?", "ok?", "kar doon?") asks something; it never commits a write.
  if (/[?？¿]/.test(String(text ?? ""))) return null;
  const norm = normalizeReplyText(text);
  if (!norm) return null;
  const words = norm.split(" ");
  if (words.length > MAX_CONFIRMATION_WORDS) return null;

  const kinds: Kind[] = [];
  let i = 0;
  while (i < words.length) {
    let matched: Kind | null = null;
    let used = 0;
    for (let n = Math.min(MAX_PHRASE_WORDS, words.length - i); n >= 1; n--) {
      const kind = PHRASES.get(words.slice(i, i + n).join(" "));
      if (kind) {
        matched = kind;
        used = n;
        break;
      }
    }
    if (!matched) return null; // some other content: not a pure confirmation
    kinds.push(matched);
    i += used;
  }

  const confirm = kinds.some((k) => k === "confirm_explicit" || k === "confirm_plain");
  const cancel = kinds.some((k) => k === "cancel_explicit" || k === "cancel_plain");
  if (confirm === cancel) return null; // only fillers, or a contradictory mix ("no ok")
  if (confirm) return { intent: "confirm", explicit: kinds.includes("confirm_explicit") };
  return { intent: "cancel", explicit: kinds.includes("cancel_explicit") };
}
