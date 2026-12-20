'use client';

/**
 * Whether Leo voice is available for the signed-in user (from GET /assistant/status, cached 60 s).
 *
 * `data.engine` is "gemini_live" when the API server has GEMINI_VOICE_API_KEY, else "browser" (the free Web
 * Speech fallback).
 */
import { useLeoStatus } from '@/lib/leo/useLeoStatus';
import type { VoiceStatus } from './api';

export function useVoiceStatus(_opts: { enabled?: boolean } = {}) {
  const q = useLeoStatus();
  const data: VoiceStatus | undefined = q.data
    ? {
        enabled: q.data.voice.available,
        configured: q.data.voice.available,
        engine: q.data.voice.engine,
        can_manage: false,
        model: null,
        voice: null,
        push_to_talk_default: false,
        vad: { start_sensitivity: 'low', end_sensitivity: 'low', silence_ms: 600, prefix_padding_ms: 200 },
      }
    : undefined;
  return { data, isLoading: q.isLoading, isError: q.isError, error: q.error };
}
