'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button, Badge } from '@yogaos/ui';
import {
  evaluateRepetitionLoopAt,
  validateVoiceoverTiming,
  type ElementTemplateRecord,
  type RepetitionLoopElementConfig,
  type SupportingAudioElementConfig,
  type TimerElementConfig,
  type VoiceoverElementConfig,
} from '@yogaos/timeline-engine';

function formatMs(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalSecs = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ElementPreviewModal({
  template,
  mediaById,
  onClose,
}: {
  template: ElementTemplateRecord;
  mediaById: Record<string, any>;
  onClose: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const lastTickRef = useRef<number | null>(null);

  // Supporting audio interactive controls
  const [supportLoop, setSupportLoop] = useState(
    template.elementType === 'SUPPORTING_AUDIO'
      ? (template.config as SupportingAudioElementConfig).loop
      : false
  );
  const [supportVolume, setSupportVolume] = useState(
    template.elementType === 'SUPPORTING_AUDIO'
      ? (template.config as SupportingAudioElementConfig).volume
      : 0.35
  );
  const supportAudioRef = useRef<HTMLAudioElement | null>(null);
  const phaseAAudioRef = useRef<HTMLAudioElement | null>(null);
  const phaseBAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastTriggeredKeyRef = useRef<string>('');

  const totalDurationMs = template.defaultDurationMs;

  useEffect(() => {
    setRunning(false);
    setElapsedMs(0);
    lastTickRef.current = null;
    lastTriggeredKeyRef.current = '';
  }, [template.id]);

  // High-precision wall-clock timer for Timer, Repetition Loop, and Supporting Audio preview
  useEffect(() => {
    if (!running) {
      lastTickRef.current = null;
      return;
    }
    lastTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const delta = now - (lastTickRef.current ?? now);
      lastTickRef.current = now;
      setElapsedMs((prev) => {
        const next = prev + delta;
        if (next >= totalDurationMs) {
          setRunning(false);
          return totalDurationMs;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [running, totalDurationMs]);

  // Spoken phase cues playback for Repetition Loop preview
  const repSnapshot =
    template.elementType === 'REPETITION_LOOP'
      ? evaluateRepetitionLoopAt(
          template.config as RepetitionLoopElementConfig,
          elapsedMs
        )
      : null;

  useEffect(() => {
    if (template.elementType !== 'REPETITION_LOOP' || !running || !repSnapshot || repSnapshot.completed) {
      return;
    }
    const cfg = template.config as RepetitionLoopElementConfig;
    if (!cfg.spokenCuesEnabled) return;

    const triggerKey = `${repSnapshot.currentRepetition}:${repSnapshot.activePhase}`;
    if (lastTriggeredKeyRef.current === triggerKey) return;
    lastTriggeredKeyRef.current = triggerKey;

    const audioEl =
      repSnapshot.activePhase === 'A'
        ? phaseAAudioRef.current
        : phaseBAudioRef.current;
    if (audioEl) {
      audioEl.currentTime = 0;
      void audioEl.play().catch(() => {});
    }
  }, [template, running, repSnapshot]);

  // Sync Supporting Audio volume & play/pause
  useEffect(() => {
    if (template.elementType !== 'SUPPORTING_AUDIO' || !supportAudioRef.current) return;
    supportAudioRef.current.volume = supportVolume;
    supportAudioRef.current.loop = supportLoop;
  }, [template.elementType, supportVolume, supportLoop]);

  const handleReset = () => {
    setRunning(false);
    setElapsedMs(0);
    lastTriggeredKeyRef.current = '';
    if (supportAudioRef.current) {
      supportAudioRef.current.pause();
      supportAudioRef.current.currentTime = 0;
    }
  };

  const renderBody = () => {
    if (template.elementType === 'VOICEOVER') {
      const cfg = template.config as VoiceoverElementConfig;
      const asset = cfg.mediaAssetId ? mediaById[cfg.mediaAssetId] : null;
      const issues = validateVoiceoverTiming(
        cfg.assignedDurationMs,
        cfg.audioDurationMs
      );
      return (
        <div className="space-y-4">
          <div className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-2">
            <div className="text-xs font-semibold uppercase text-stone-500">
              Spoken Instruction Script
            </div>
            <p className="text-sm text-stone-900 whitespace-pre-wrap">{cfg.text}</p>
            {cfg.visualInstructionText && (
              <div className="pt-2 border-t border-stone-200">
                <span className="text-xs font-semibold uppercase text-emerald-700 block">
                  Participant Visual Cue
                </span>
                <p className="text-sm text-emerald-950">{cfg.visualInstructionText}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <Badge variant="outline">
              Assigned: {(cfg.assignedDurationMs / 1000).toFixed(1)}s
            </Badge>
            <Badge variant="outline">
              Actual Audio: {cfg.audioDurationMs ? `${(cfg.audioDurationMs / 1000).toFixed(1)}s` : 'Unknown'}
            </Badge>
            <Badge variant="outline">Volume: {Math.round(cfg.volume * 100)}%</Badge>
          </div>

          {issues.map((issue) => (
            <div
              key={issue.code}
              className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
            >
              {issue.message}
            </div>
          ))}

          {asset?.url ? (
            <audio controls preload="metadata" className="w-full" src={asset.url}>
              Audio preview unsupported.
            </audio>
          ) : (
            <p className="text-xs text-stone-500">No audio file linked to this voiceover template yet.</p>
          )}
        </div>
      );
    }

    if (template.elementType === 'TIMER') {
      const cfg = template.config as TimerElementConfig;
      const shownMs =
        cfg.mode === 'COUNTDOWN'
          ? Math.max(0, cfg.durationMs - elapsedMs)
          : Math.min(cfg.durationMs, elapsedMs);
      const pct = Math.min(100, Math.round((elapsedMs / Math.max(1, cfg.durationMs)) * 100));

      return (
        <div className="space-y-4">
          <div className="rounded-xl bg-stone-950 p-6 text-center text-white space-y-2">
            <div className="flex justify-center gap-2 text-xs">
              <Badge variant="outline" className="border-stone-700 text-stone-300">
                {cfg.mode === 'COUNTDOWN' ? 'Countdown' : 'Count-up'}
              </Badge>
              <Badge variant="outline" className="border-stone-700 text-stone-300">
                {cfg.participantScreenVisible ? 'Visible on Participant Screen' : 'Instructor Only'}
              </Badge>
            </div>
            {cfg.displayText && (
              <div className="text-sm font-medium text-emerald-300">{cfg.displayText}</div>
            )}
            <div className="text-5xl font-black tabular-nums tracking-tight">
              {formatMs(shownMs)}
            </div>
            <div className="mx-auto h-2 w-full max-w-sm overflow-hidden rounded-full bg-stone-800">
              <div
                className="h-full bg-emerald-500 transition-all duration-100"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {!running ? (
              <Button
                type="button"
                onClick={() => {
                  if (elapsedMs >= cfg.durationMs) setElapsedMs(0);
                  setRunning(true);
                }}
              >
                {elapsedMs > 0 && elapsedMs < cfg.durationMs ? 'Resume' : 'Start Timer'}
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => setRunning(false)}>
                Pause
              </Button>
            )}
            <Button type="button" variant="outline" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </div>
      );
    }

    if (template.elementType === 'REPETITION_LOOP') {
      const cfg = template.config as RepetitionLoopElementConfig;
      const snap = repSnapshot!;
      const phaseAAsset = cfg.phaseAAudioMediaId ? mediaById[cfg.phaseAAudioMediaId] : null;
      const phaseBAsset = cfg.phaseBAudioMediaId ? mediaById[cfg.phaseBAudioMediaId] : null;

      return (
        <div className="space-y-4">
          {phaseAAsset?.url && <audio ref={phaseAAudioRef} preload="auto" src={phaseAAsset.url} />}
          {phaseBAsset?.url && <audio ref={phaseBAudioRef} preload="auto" src={phaseBAsset.url} />}

          <div className="rounded-xl bg-stone-950 p-6 text-center text-white space-y-3">
            <div className="flex flex-wrap justify-center gap-2 text-xs">
              <Badge variant="outline" className="border-stone-700 text-stone-300">
                Rep {snap.currentRepetition} / {snap.totalRepetitions}
              </Badge>
              <Badge variant="outline" className="border-stone-700 text-stone-300">
                Total Remaining: {formatMs(snap.overallRemainingMs)}
              </Badge>
              {cfg.spokenCuesEnabled && (
                <Badge variant="outline" className="border-emerald-700 text-emerald-300">
                  Spoken Cues On
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div
                className={`rounded-lg border p-3 ${
                  !snap.completed && snap.activePhase === 'A'
                    ? 'border-emerald-400 bg-emerald-950/70 text-white'
                    : 'border-stone-800 bg-stone-900 text-stone-400'
                }`}
              >
                <div className="text-[11px] uppercase">Phase A ({(cfg.phaseADurationMs / 1000).toFixed(1)}s)</div>
                <div className="text-lg font-bold">{cfg.phaseAText}</div>
              </div>
              <div
                className={`rounded-lg border p-3 ${
                  !snap.completed && snap.activePhase === 'B'
                    ? 'border-amber-400 bg-amber-950/70 text-white'
                    : 'border-stone-800 bg-stone-900 text-stone-400'
                }`}
              >
                <div className="text-[11px] uppercase">Phase B ({(cfg.phaseBDurationMs / 1000).toFixed(1)}s)</div>
                <div className="text-lg font-bold">{cfg.phaseBText}</div>
              </div>
            </div>

            <div className="pt-2">
              <div className="text-xs uppercase tracking-widest text-stone-400">
                {snap.completed ? 'Completed' : `Active: ${snap.activePhaseText}`}
              </div>
              <div className="text-4xl font-black tabular-nums">
                {formatMs(snap.phaseRemainingMs)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {!running ? (
              <Button
                type="button"
                onClick={() => {
                  if (elapsedMs >= totalDurationMs) {
                    setElapsedMs(0);
                    lastTriggeredKeyRef.current = '';
                  }
                  setRunning(true);
                }}
              >
                {elapsedMs > 0 && elapsedMs < totalDurationMs ? 'Resume Loop' : 'Start Loop'}
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => setRunning(false)}>
                Pause
              </Button>
            )}
            <Button type="button" variant="outline" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </div>
      );
    }

    // SUPPORTING_AUDIO
    const cfg = template.config as SupportingAudioElementConfig;
    const asset = mediaById[cfg.mediaAssetId];
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="outline">
            Assigned Duration: {(cfg.assignedDurationMs / 1000).toFixed(0)}s
          </Badge>
          <Badge variant="outline">
            {cfg.duckDuringVoiceover ? 'Auto-duck during Voiceover' : 'No Voiceover Ducking'}
          </Badge>
        </div>

        {asset?.url ? (
          <div className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-3">
            <div className="text-sm font-semibold text-stone-800">{asset.title}</div>
            <audio
              ref={supportAudioRef}
              controls
              loop={supportLoop}
              preload="metadata"
              className="w-full"
              src={asset.url}
            >
              Audio preview unsupported.
            </audio>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <label className="flex items-center gap-2 text-sm text-stone-700">
                <input
                  type="checkbox"
                  checked={supportLoop}
                  onChange={(e) => setSupportLoop(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                />
                Loop audio during preview
              </label>
              <label className="block text-xs font-semibold uppercase text-stone-600">
                Volume: {Math.round(supportVolume * 100)}%
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={supportVolume}
                  onChange={(e) => setSupportVolume(Number(e.target.value))}
                  className="mt-1 w-full accent-emerald-600"
                />
              </label>
            </div>
          </div>
        ) : (
          <p className="text-xs text-rose-600">Referenced supporting audio asset was not found.</p>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between border-b pb-3">
          <div>
            <Badge variant="outline" className="mb-1 text-xs">
              {template.elementType.replace('_', ' ')}
            </Badge>
            <h2 className="text-lg font-bold text-stone-900">{template.title}</h2>
            {template.description && (
              <p className="text-xs text-stone-500 mt-0.5">{template.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-400 hover:text-stone-600"
          >
            ✕
          </button>
        </div>

        {renderBody()}

        <div className="flex justify-end pt-3 border-t">
          <Button variant="outline" onClick={onClose}>
            Close Preview
          </Button>
        </div>
      </div>
    </div>
  );
}
