"use client";
/**
 * Voice-mode controls (ported from the hotel app): mute, push-to-talk (toggle + hold button), stop Leo
 * talking, mic picker and end conversation. Everything goes through the engine's public API (`LeoVoiceApi`).
 */
import { useState } from "react";
import { Hand, Mic, MicOff, PhoneOff, Settings2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LeoVoiceApi, VoiceSnapshot } from "@/lib/voice/types";

const round =
  "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-leo-surface disabled:pointer-events-none disabled:opacity-40";
const tone = {
  plain: "border-border bg-leo-surface text-foreground/80 hover:bg-leo-surface-hover hover:text-foreground",
  on: "border-leo-accent-border bg-accent text-primary hover:bg-leo-accent-soft-hover",
  danger: "border-transparent bg-danger text-white hover:bg-danger/90",
};

export function VoiceControls({ voice, compact = false }: { voice: LeoVoiceApi; compact?: boolean }) {
  const { snapshot: s } = voice;
  const size = compact ? "h-11 w-11 sm:h-10 sm:w-10" : "h-12 w-12";
  const [devices, setDevices] = useState<MediaDeviceInfo[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [deviceError, setDeviceError] = useState(false);
  // the last mic switch: it failed when the engine reported a NEW non-fatal mic error after it (the
  // controller does not reject), or when the call itself rejected
  const [attempt, setAttempt] = useState<{ prev: string | null; errBefore: VoiceSnapshot["error"]; rejected: boolean } | null>(null);
  const failed = s.state === "error";
  const switchFailed = !!attempt && (attempt.rejected || (s.error !== attempt.errBefore && s.error?.code === "mic_unavailable"));
  // a failed switch shows the mic that is still in use, not the one that did not work
  const shownDevice = switchFailed ? attempt!.prev : s.deviceId;

  const switchTo = (id: string) => {
    const prev = s.deviceId;
    setAttempt({ prev, errBefore: s.error, rejected: false });
    voice.selectInput(id).catch(() => setAttempt({ prev, errBefore: s.error, rejected: true }));
  };

  const openPicker = async () => {
    if (pickerOpen) {
      setPickerOpen(false);
      return;
    }
    setPickerOpen(true);
    try {
      setDevices(await voice.listInputs());
      setDeviceError(false);
    } catch {
      setDevices([]);
      setDeviceError(true);
    }
  };

  return (
    <div className="grid gap-3">
      {s.pushToTalk && !failed && (
        <button
          type="button"
          data-ptt-hold
          aria-label="Hold to talk (Space)"
          aria-pressed={s.pttHeld}
          disabled={s.muted}
          onPointerDown={(e) => {
            e.preventDefault();
            try {
              e.currentTarget.setPointerCapture?.(e.pointerId);
            } catch {
              /* capture not available */
            }
            voice.pttDown();
          }}
          onPointerUp={() => voice.pttUp()}
          onPointerCancel={() => voice.pttUp()}
          onLostPointerCapture={() => s.pttHeld && voice.pttUp()}
          onContextMenu={(e) => e.preventDefault()}
          className={cn(
            "leo-ptt mx-auto flex h-14 w-full max-w-xs cursor-pointer select-none items-center justify-center gap-2 rounded-full border text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40",
            s.pttHeld ? "border-transparent bg-primary text-primary-foreground" : "border-leo-accent-border bg-accent text-primary",
          )}
        >
          <Mic className="h-5 w-5" />
          {s.pttHeld ? "Speak now (release to send)" : "Hold and speak"}
        </button>
      )}

      <div className="flex items-center justify-center gap-3" role="toolbar" aria-label="Voice controls">
        <button
          type="button"
          onClick={() => voice.setMuted(!s.muted)}
          aria-pressed={s.muted}
          aria-label={s.muted ? "Unmute the microphone" : "Mute the microphone"}
          title={s.muted ? "Unmute" : "Mute"}
          disabled={failed}
          className={cn(round, size, s.muted ? tone.on : tone.plain)}
        >
          {s.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        <button
          type="button"
          onClick={() => voice.setPushToTalk(!s.pushToTalk)}
          aria-pressed={s.pushToTalk}
          aria-label={s.pushToTalk ? "Turn push-to-talk off" : "Turn push-to-talk on"}
          title="Push-to-talk (hold Space)"
          disabled={failed}
          className={cn(round, size, s.pushToTalk ? tone.on : tone.plain)}
        >
          <Hand className="h-5 w-5" />
        </button>

        {s.state === "speaking" && (
          <button type="button" onClick={() => voice.interrupt()} aria-label="Stop Leo talking" title="Stop Leo talking" className={cn(round, size, tone.plain)}>
            <VolumeX className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => void openPicker()}
          aria-expanded={pickerOpen}
          aria-label="Choose a microphone"
          title="Choose a microphone"
          className={cn(round, size, pickerOpen ? tone.on : tone.plain)}
        >
          <Settings2 className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => voice.stop()}
          aria-label="End voice"
          title="End (Esc)"
          className={cn(round, compact ? "h-11 w-14 sm:h-10" : "h-12 w-16", tone.danger)}
        >
          <PhoneOff className="h-5 w-5" />
        </button>
      </div>

      {pickerOpen && (
        <div className="mx-auto w-full max-w-xs">
          <label className="mb-1 block text-xs font-medium text-muted-foreground" htmlFor="leo-mic-picker">Mic</label>
          <select
            id="leo-mic-picker"
            value={shownDevice ?? ""}
            disabled={!devices}
            aria-invalid={switchFailed || undefined}
            aria-describedby={switchFailed ? "leo-mic-picker-error" : undefined}
            onChange={(e) => {
              if (e.target.value) switchTo(e.target.value);
            }}
            className="h-10 w-full rounded-md border border-input bg-leo-surface px-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {!devices && <option value="">Looking for microphones…</option>}
            {devices && !shownDevice && <option value="">Default mic</option>}
            {devices?.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Mic ${i + 1}`}</option>
            ))}
          </select>
          {switchFailed && (
            <p id="leo-mic-picker-error" role="alert" className="mt-1 text-xs text-danger" data-mic-switch-error>
              That microphone did not start. The previous one is still in use; pick another microphone.
            </p>
          )}
          {deviceError && <p className="mt-1 text-xs text-danger">Could not list the microphones.</p>}
          {devices && devices.length === 0 && !deviceError && <p className="mt-1 text-xs text-muted-foreground">No microphone found.</p>}
        </div>
      )}
    </div>
  );
}
