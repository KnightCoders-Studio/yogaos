'use client';

/**
 * React entry point of Leo's realtime voice: `const voice = useLeoVoice()`.
 *
 * One engine instance per signed-in user per tab (a module-level controller, shared by every
 * component that calls the hook). It stops when the last component using it unmounts (after a short
 * grace, so a remount on navigation keeps the conversation), on sign-out, on tab close, and after the
 * tab has been hidden for a long time (the mic stops sending after 1 min hidden, the session ends
 * after 5 min).
 *
 * `voice.start()` must be called directly from the user's tap / click handler.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useMe } from '@/components/providers';
import { setSpeechCurrency } from './speech';
import type { LeoVoiceApi, VoiceSnapshot } from './types';
import { detectSupport, disposeVoiceControllers, getVoiceController } from './voiceController';
import { initialMachine, toSnapshot } from './voiceMachine';

const IDLE_SNAPSHOT: VoiceSnapshot = Object.freeze(toSnapshot(initialMachine())) as VoiceSnapshot;
const noopSubscribe = () => () => undefined;
const idleSnapshot = () => IDLE_SNAPSHOT;
const NO_SUPPORT = Object.freeze({ gemini: false, browser: false });
let supportCache: { gemini: boolean; browser: boolean } | null = null;
/** Stable client value; the server (and hydration) render sees "unsupported". */
const clientSupport = () => (supportCache ??= Object.freeze(detectSupport()));
const serverSupport = () => NO_SUPPORT;

export function useLeoVoice(): LeoVoiceApi {
  // useMe throws outside the app layout: mount the voice UI only under MeProvider
  const { user, org } = useMe();
  const userId = user?.id ? String(user.id) : null;
  const currency = org?.currency ?? null;
  const controller = useMemo(() => (userId && typeof window !== 'undefined' ? getVoiceController(userId) : null), [userId]);

  const snapshot = useSyncExternalStore(
    controller ? controller.subscribe : noopSubscribe,
    controller ? controller.getSnapshot : idleSnapshot,
    idleSnapshot
  );

  useEffect(() => {
    if (!controller) return;
    return controller.retain();
  }, [controller]);

  // spoken amounts use the organization currency ("1,250 dollars", "1,25,000 rupaye")
  useEffect(() => {
    setSpeechCurrency(currency);
  }, [currency]);

  // signed out: no voice session may outlive the user
  useEffect(() => {
    if (!userId) disposeVoiceControllers();
  }, [userId]);

  const supported = useSyncExternalStore(noopSubscribe, clientSupport, serverSupport);

  return useMemo<LeoVoiceApi>(
    () => ({
      snapshot,
      supported,
      start: (opts) => (controller ? controller.start(opts) : Promise.resolve()),
      stop: () => controller?.stop(),
      setMuted: (m) => controller?.setMuted(m),
      setPushToTalk: (on) => controller?.setPushToTalk(on),
      pttDown: () => controller?.pttDown(),
      pttUp: () => controller?.pttUp(),
      interrupt: () => controller?.interrupt(),
      getLevels: () => (controller ? controller.getLevels() : { input: 0, output: 0 }),
      listInputs: () => (controller ? controller.listInputs() : Promise.resolve([])),
      selectInput: (id) => (controller ? controller.selectInput(id) : Promise.resolve()),
    }),
    [controller, snapshot, supported]
  );
}
