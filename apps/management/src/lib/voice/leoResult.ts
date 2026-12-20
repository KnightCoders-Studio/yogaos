/**
 * What the voice layer does with Leo's answer (pure, unit-tested).
 *
 * - `toolResultFor`: the compact `ask_leo` function result sent to Gemini Live. The voice model reads
 *   it out in natural speech; it must not add facts (the server-side system instruction says so).
 * - `browserSpeechFor`: what the browser engine (no voice model) reads out itself: a short version.
 */
import type { AskLeoVoiceResult } from './types';
import { REPLY_CHARS, toSpeakable, truncateAtSentence } from './speech';

export type AskLeoStatus = 'answered' | 'confirmation_pending' | 'executed' | 'failed';

export interface AskLeoToolResult {
  status: AskLeoStatus;
  /** Leo's reply as plain text (markdown stripped), at most ~1500 characters. */
  reply: string;
  /** One-line summary of the confirmation card now waiting in the chat, or null. */
  pending_card_summary: string | null;
  /** Result of a card executed by this request, or null. */
  executed: { ok: boolean; message: string } | null;
}

export function toolResultFor(r: AskLeoVoiceResult): AskLeoToolResult {
  const reply = toSpeakable(r.reply, REPLY_CHARS);
  const executed = r.executed ? { ok: r.executed.ok, message: toSpeakable(r.executed.message, 500) } : null;
  const summary = r.pendingCard?.summary ? toSpeakable(r.pendingCard.summary, 300) : null;
  let status: AskLeoStatus = 'answered';
  // executed AND a pending card: a queued multi-task request moved on to its next task's card (the voice
  // persona says "ho gaya" and reads the new card)
  if (executed) status = executed.ok ? 'executed' : 'failed';
  else if (summary) status = 'confirmation_pending';
  return { status, reply, pending_card_summary: summary, executed };
}

/** Error result: the model must say it could not get the answer (and not invent one). */
export function toolErrorFor(code: string): { error: string } {
  const why =
    code === 'busy'
      ? 'Leo is still busy with the previous request.'
      : code === 'chat_unavailable'
        ? 'The chat is not available right now.'
        : 'Leo could not answer right now.';
  return { error: `${why} Tell the user briefly in their language and offer to try again. Do not guess the answer.` };
}

/** Short spoken text for the browser engine. */
export function browserSpeechFor(r: AskLeoVoiceResult, maxChars = 360): string {
  if (r.executed) {
    const msg = truncateAtSentence(toSpeakable(r.executed.message, 400), 220);
    if (!r.executed.ok) return `Yeh nahi ho paya. ${msg}`.trim();
    // a queued multi-task request: the next task's card is waiting right after this one
    if (r.pendingCard) {
      return `Ho gaya. Ab agla kaam: ${toSpeakable(r.pendingCard.summary, 200)} Confirm karne ke liye confirm boliye.`;
    }
    return `Ho gaya. ${msg}`.trim();
  }
  const reply = toSpeakable(r.reply, 4000);
  let text = truncateAtSentence(reply, maxChars);
  const cut = text.length < reply.length;
  if (r.pendingCard) {
    if (!/confirm/i.test(text)) text = `${text} ${toSpeakable(r.pendingCard.summary, 200)} Confirm karne ke liye confirm boliye.`.trim();
  } else if (cut) {
    text = `${text} Baaki details chat mein hain.`;
  }
  return text || 'Maaf kijiye, jawab nahi mila.';
}
