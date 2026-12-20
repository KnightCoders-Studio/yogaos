// Assistant Leo: the app-written "[App note: ...]" lines of the model history, and the card-claim check.
//
// The model never sees the cards themselves: the chat history turns each card into a bracketed
// `[App note: ...]` line (history.ts). A plain sentence there ("I prepared this action for your
// confirmation: ...") was copied by the model into its own later replies, so the notes are bracketed, and
// any note the model copies into its own text is removed again: on stream end, on load from storage and
// before the text goes back into the history, where a copied note would read as a real card.
//
// Pure module: no React, no browser APIs. Ported from the hotel app (components/assistant/chatStore.ts).

/**
 * The model's reply says a card is ready ("card taiyar hai", "Confirm dabaiye"). Mirrors the server's claim
 * check (the fake-card guard in src/server/ai/chat.ts): the same phrases are tested on both sides.
 */
export const CARD_CLAIM_RE =
  /(?<![a-z])card\s+(?:abhi\s+)?(?:taiyar|taiyaar|tayyar|tayar|tyar|ready|bana\s+(?:diya|di|hai|liya)|bana|prepared|shown|dikh\w*|upar|neeche|niche)(?![a-z])|(?<![a-z])confirm\s+(?:dabaiye|dabayein|dabaye|dabao|daba\s+dijiye|press|button|par\s+tap|pe\s+tap|kijiye|kar\s+dijiye)(?![a-z])|(?<![a-z])(?:tap|press|click)\s+(?:on\s+)?confirm(?![a-z])|(?<![a-z])action\s+card(?![a-z])|(?<![a-z])(?:confirmation|confirm)\s+card(?![a-z])|(?<![a-z])card\s+is\s+ready(?![a-z])/i;
const WEAK_CLAIM_RE = /(?<![a-z])confirm\s+(?:kijiye|kar\s+dijiye)(?![a-z])/gi;
const DETAIL_RE =
  /(?<![a-z])(?:naam|name|amount|number|details?|kaun\w*|kitn\w*|which|what|sahi|batay\w*|batai\w*|spelling|date|tarikh)(?![a-z])/i;
/** "ID card ready hai", "visiting card taiyar hai": some other card, not a confirmation card. */
const OTHER_CARD_RE =
  /(?<![a-z])(?:key|registration|reg|id|grc|welcome|access|credit|debit|visiting|business|aadhaar|aadhar|pan|smart|gift|loyalty|membership)\s+card(?![a-z])/gi;

/**
 * Whether a reply says a confirmation card is ready / asks to press Confirm. A question ("naam confirm
 * kijiye?"), a "confirm kijiye" that asks about a detail, and another kind of card ("ID card ready hai") never count.
 */
export function claimsCard(text: string): boolean {
  const sentences = String(text || "").match(/[^.!?\n।]+[.!?।]*/g) ?? [];
  return sentences.some((raw) => {
    const s = raw.replace(OTHER_CARD_RE, " ");
    if (s.trim().endsWith("?") || !CARD_CLAIM_RE.test(s)) return false;
    return CARD_CLAIM_RE.test(s.replace(WEAK_CLAIM_RE, " ")) || !DETAIL_RE.test(s);
  });
}

/** Added to the history under a reply that claims a card when no card came with it. */
export const NO_CARD_NOTE = "[App note: no card was shown with this reply; nothing is waiting for the user's Confirm]";
/** Shown when a reply was nothing but a copied app note: never an empty bubble (mirrors the server). */
export const NO_CARD_FALLBACK = "Sorry, the card could not be created. Please send your request again.";

/**
 * An app note inside the MODEL's text: the current form (`[App note: ...]`), the older one (`[Action card ...]`),
 * any `[... outcome below ...]` and `[Queued task N/M]`, also copied in round brackets. A note ends at its own
 * closing bracket (text after it on the line is kept), a note the model never closed runs to the end of its line,
 * and one wrapped onto a second line to its closing bracket there.
 */
const APP_NOTE_START = /[[(](?=\s*(?:App\s+note|Action\s+card|Queued\s+task\s+\d)|[^[\]()\n]{0,120}?outcome\s+below)/i;

function noteEnd(text: string, start: number): number {
  const open = text[start];
  const close = open === "[" ? "]" : ")";
  const eolAt = text.indexOf("\n", start);
  const eol = eolAt < 0 ? text.length : eolAt;
  let depth = 0;
  let lines = 0;
  for (let j = start; j < text.length; j++) {
    const c = text[j];
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return j + 1;
    } else if (c === "\n") {
      lines++;
      if (lines > 1) break;
    }
  }
  return eol;
}

/** Whether the text holds a copied app note. */
export function hasAppNote(content: string): boolean {
  return !!content && APP_NOTE_START.test(content);
}

/** The model's text without any copied app note (old and new forms). */
export function stripAppNotes(content: string): string {
  if (!hasAppNote(content)) return content;
  const parts: string[] = [];
  let pos = 0;
  for (;;) {
    const rest = content.slice(pos);
    const m = APP_NOTE_START.exec(rest);
    if (!m) {
      parts.push(rest);
      break;
    }
    const start = pos + m.index;
    parts.push(content.slice(pos, start).replace(/[ \t]+$/, ""));
    pos = noteEnd(content, start);
    while (pos < content.length && (content[pos] === " " || content[pos] === "\t")) pos++;
    const before = parts.join("");
    const lineStart = before === "" || before.endsWith("\n");
    // a line that was only a note goes away entirely (its line break too)
    if (lineStart && content[pos] === "\n") pos++;
    else if (!lineStart && pos < content.length && !"\n.,!?;:".includes(content[pos])) parts.push(" ");
  }
  return parts
    .join("")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The model sometimes ends its reply by repeating the card ("I prepared this action for your confirmation:
 * <summary>") or copies an app note from the history. A copied app note is always dropped, with or without a
 * card (it is never text for the user); the summary sentence only under a card, which already shows it, and
 * never down to an empty message.
 */
export function stripCardEcho(content: string, hasCard: boolean): string {
  const cleaned = stripAppNotes(content);
  // a reply that was nothing but a copied note and came with no card: an honest line, never an empty bubble
  if (!cleaned && !hasCard && hasAppNote(content)) return NO_CARD_FALLBACK;
  if (!hasCard || !cleaned) return cleaned;
  const out = cleaned.replace(/\s*I(?:'ve| have)? prepared this action for your confirmation\s*:[\s\S]*$/i, "").trimEnd();
  return out || cleaned;
}
