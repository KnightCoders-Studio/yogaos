'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { Button, Badge } from '@yogaos/ui';
import type { TtsLanguage, TtsVoiceOption } from '@yogaos/contracts';

const LANGUAGES: { value: TtsLanguage; label: string; hint: string }[] = [
  { value: 'en-us', label: 'English (US)', hint: 'Clear neutral US pronunciation for English & Sanskrit poses' },
  { value: 'en-gb', label: 'English (UK)', hint: 'Calm UK pronunciation' },
  { value: 'hi', label: 'Hindi (Devanagari)', hint: 'Best accuracy with Devanagari script (e.g. गहरी सांस अंदर लें)' },
  { value: 'hinglish', label: 'Hinglish (Mixed)', hint: 'Stitches English/Latin and Devanagari Hindi phrases cleanly' },
];

export interface VoiceoverStudioPanelProps {
  token: string;
  tenantId: string | null;
  canManage: boolean;
  initialTitle?: string;
  initialText?: string;
  compact?: boolean;
  onSaved?: (asset: any) => void;
  saveLabel?: string;
  folderId?: string|null;
}

export function VoiceoverStudioPanel({
  token,
  tenantId,
  canManage,
  initialTitle = '',
  initialText = '',
  compact = false,
  onSaved,
  folderId,
  saveLabel = 'Save to Media Library',
}: VoiceoverStudioPanelProps) {
  const [voices, setVoices] = useState<TtsVoiceOption[]>([]);
  const [providerInfo, setProviderInfo] = useState<{ provider: string; license: string } | null>(null);
  const [loadingVoices, setLoadingVoices] = useState(true);

  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState('');
  const [text, setText] = useState(initialText);
  const [language, setLanguage] = useState<TtsLanguage>('en-us');
  const [voiceId, setVoiceId] = useState('af_bella');
  const [speed, setSpeed] = useState(0.95);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [preview, setPreview] = useState<{
    audioDataUrl: string;
    mimeType: string;
    durationMs: number;
    durationSeconds: number;
    textHash: string;
    cached: boolean;
    existingAssetId: string | null;
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const loadVoices = async () => {
      setLoadingVoices(true);
      try {
        const client = getApiClient();
        client.setAuthToken(token);
        if (tenantId) client.setTenantId(tenantId);
        const res = await client.getTtsVoices();
        if (!cancelled) {
          setVoices(res.voices || []);
          setProviderInfo({ provider: res.provider, license: res.license });
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Failed to load TTS voices');
      } finally {
        if (!cancelled) setLoadingVoices(false);
      }
    };
    void loadVoices();
    return () => {
      cancelled = true;
    };
  }, [token, tenantId]);

  const filteredVoices = useMemo(
    () => voices.filter((v) => v.language === language),
    [voices, language]
  );

  useEffect(() => {
    if (filteredVoices.length > 0 && !filteredVoices.some((v) => v.id === voiceId)) {
      setVoiceId(filteredVoices[0].id);
    }
  }, [filteredVoices, voiceId]);

  // Clear stale preview automatically when source text or voice settings change
  useEffect(() => {
    setPreview(null);
  }, [text, language, voiceId, speed]);

  const selectedVoice = filteredVoices.find((v) => v.id === voiceId);

  const handleGenerate = async (skipCache = false) => {
    if (!text.trim()) {
      setError('Enter instruction text before generating audio.');
      return;
    }
    setGenerating(true);
    setError(null);
    setStatusMsg(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      const res = await client.generateTtsPreview({
        text: text.trim(),
        language,
        voiceId,
        speed,
        skipCache,
      });
      setPreview(res);
      setStatusMsg(
        res.cached
          ? `Loaded cached audio (${(res.durationMs / 1000).toFixed(1)}s).`
          : `Generated fresh audio (${(res.durationMs / 1000).toFixed(1)}s).`
      );
    } catch (err: any) {
      setError(err?.message || 'TTS audio generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async (regenerate = false) => {
    if (!title.trim() || title.trim().length < 2) {
      setError('Instruction title (at least 2 characters) is required to save.');
      return;
    }
    if (!text.trim()) {
      setError('Instruction text is required.');
      return;
    }
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      const res = await client.saveTtsAudio({
        folderId,
        title: title.trim(),
        description: description.trim() || undefined,
        text: text.trim(),
        language,
        voiceId,
        speed,
        regenerate,
      });
      setStatusMsg(
        res.reusedExisting
          ? `Matched existing Media Library voiceover "${res.asset.title}".`
          : `Saved "${res.asset.title}" to Media Library (${res.asset.durationSeconds}s).`
      );
      onSaved?.(res.asset);
    } catch (err: any) {
      setError(err?.message || 'Failed to save voiceover to Media Library.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={compact ? 'space-y-4' : 'rounded-xl border border-stone-200 bg-white p-6 shadow-sm space-y-5'}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Voiceover Studio (Open-Source TTS)</h2>
          <p className="mt-1 text-xs text-stone-500">
            Generate calm, pre-recorded yoga instructions in English, Hindi, or Hinglish before class.
          </p>
        </div>
        {providerInfo && (
          <Badge variant="outline" className="text-xs">
            {providerInfo.provider} · {providerInfo.license}
          </Badge>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      {!canManage ? (
        <p className="text-sm text-stone-500">Only Owners, Managers, Instructors, or Therapists can generate voiceovers.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                Instruction Title *
              </label>
              <input
                type="text"
                placeholder="e.g. Sun Salutation Inhale Cue"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {!compact && (
              <div>
                <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                  Notes / Description (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Gentle opening breath instruction"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
              Instruction Text *
            </label>
            <textarea
              rows={compact ? 3 : 4}
              placeholder="e.g. Inhale deeply, raise both arms overhead into Urdhva Hastasana, and hold for five steady breaths."
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-full rounded-md border border-stone-300 bg-white p-3 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-stone-500">
              {LANGUAGES.find((l) => l.value === language)?.hint}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as TtsLanguage)}
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                Voice
              </label>
              <select
                disabled={loadingVoices}
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none"
              >
                {filteredVoices.map((v) => (
                  <option key={`${v.language}-${v.id}`} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              {selectedVoice?.notes && (
                <p className="mt-1 text-xs text-stone-500">{selectedVoice.notes}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                Speaking Speed: {speed.toFixed(2)}x
              </label>
              <input
                type="range"
                min={0.7}
                max={1.3}
                step={0.05}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="mt-2 w-full accent-emerald-600"
              />
              <div className="flex justify-between text-[11px] text-stone-400">
                <span>0.70x Calm</span>
                <span>1.00x Normal</span>
                <span>1.30x Brisk</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button
              type="button"
              onClick={() => void handleGenerate(false)}
              disabled={generating || saving || !text.trim()}
            >
              {generating ? 'Generating Audio...' : preview ? 'Preview Ready' : 'Generate Audio'}
            </Button>

            {preview && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleGenerate(true)}
                disabled={generating || saving}
              >
                Regenerate
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => void handleSave(false)}
              disabled={generating || saving || !text.trim() || title.trim().length < 2}
            >
              {saving ? 'Saving...' : saveLabel}
            </Button>
          </div>

          {preview && (
            <div className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-stone-600">
                  Generated Audio Preview
                </span>
                <div className="flex items-center gap-2 text-xs">
                  <Badge variant="outline">
                    Actual Duration: {(preview.durationMs / 1000).toFixed(1)}s ({preview.durationMs} ms)
                  </Badge>
                  <Badge variant="outline">
                    {preview.cached ? 'Cached' : 'Fresh'}
                  </Badge>
                </div>
              </div>
              <audio controls preload="metadata" className="w-full" src={preview.audioDataUrl}>
                Your browser does not support audio playback.
              </audio>
              {preview.existingAssetId && (
                <p className="text-xs text-emerald-700">
                  Identical audio already exists in Media Library. Saving will reuse it unless you click Regenerate to create a new asset.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
