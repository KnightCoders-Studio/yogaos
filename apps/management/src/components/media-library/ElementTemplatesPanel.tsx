'use client';

import {loadRecentLibraryItems} from '../../lib/recent-library-items';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {AddElementAssetMenu} from './AddElementAssetMenu';
import {SpokenFunctionalInspector} from '../spoken-functional-inspector';
import {functionalTemplateConfig} from '../../lib/functional-template-config';
import type {TtsVoiceOption} from '@yogaos/contracts';
import { getApiClient } from '@yogaos/api-client';
import { Button, Badge } from '@yogaos/ui';
import {
  calculateRepetitionLoopTotalMs,instantiateElementTemplate,
  RepetitionLoopElementConfigSchema,
  validateRepetitionLoopTiming,
  validateVoiceoverTiming,
  type ElementTemplateRecord,
  type ElementType,
  type RepetitionLoopElementConfig,
  type SupportingAudioElementConfig,
  type TimerElementConfig,
  type VoiceoverElementConfig,
} from '@yogaos/timeline-engine';
import {MediaItemFolderMenu} from './MediaItemFolderMenu';
import { ElementPreviewModal } from './ElementPreviewModal';
import { VoiceoverStudioPanel } from './VoiceoverStudioPanel';

const ELEMENT_TYPES: { value: ElementType | ''; label: string }[] = [
  { value: '', label: 'All Element Types' },
  { value: 'VOICEOVER', label: 'Voiceover' },
  { value: 'TIMER', label: 'Timer' },
  { value: 'REPETITION_LOOP', label: 'Repetition Loop' },
  { value: 'SUPPORTING_AUDIO', label: 'Supporting Audio' },
];

function formatDurationMs(ms: number): string {
  const secs = Math.round(ms / 1000);
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  if (mins === 0) return `${rem}s`;
  if (rem === 0) return `${mins}m`;
  return `${mins}m ${rem}s`;
}

function getAudioDurationMs(asset: any): number | null {
  const metaMs = Number(asset?.metadata?.durationMs);
  if (Number.isFinite(metaMs) && metaMs > 0) return Math.round(metaMs);
  if (asset?.durationSeconds && asset.durationSeconds > 0) return asset.durationSeconds * 1000;
  return null;
}

export function ElementTemplatesPanel({
  token,
  tenantId,
  canManage,
  refreshSignal = 0,
  folderId = null,
  recentIds,
  onOpened,
}: {
  token: string;
  tenantId: string | null;
  canManage: boolean;
  refreshSignal?: number;
  folderId?: string | null;
  recentIds?:string[];
  onOpened?:(id:string)=>void;
}) {
  const [templates, setTemplates] = useState<ElementTemplateRecord[]>([]);
  const [audioAssets, setAudioAssets] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedType, setSelectedType] = useState<ElementType | ''>('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [previewTemplate, setPreviewTemplate] = useState<ElementTemplateRecord | null>(null);

  // Create / Edit Dialog State
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showInlineTts, setShowInlineTts] = useState(false);
  const [speechConfig,setSpeechConfig]=useState<Record<string,unknown>>({});
  const [voices,setVoices]=useState<TtsVoiceOption[]>([]);
  const [speechError,setSpeechError]=useState('');
  const acceptSpeechAsset=useCallback((asset:any)=>setAudioAssets(old=>[asset,...old.filter(a=>a.id!==asset.id)]),[]);

  const [formType, setFormType] = useState<ElementType>('TIMER');
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formTags, setFormTags] = useState('');

  // Voiceover Config
  const [voText, setVoText] = useState('');
  const [voMediaId, setVoMediaId] = useState('');
  const [voAudioDurationMs, setVoAudioDurationMs] = useState<number | null>(null);
  const [voAssignedSecs, setVoAssignedSecs] = useState(15);
  const [voVolume, setVoVolume] = useState(1);
  const [voVisualText, setVoVisualText] = useState('');

  // Timer Config
  const [timerSecs, setTimerSecs] = useState(30);
  const [timerMode, setTimerMode] = useState<'COUNTDOWN' | 'COUNT_UP'>('COUNTDOWN');
  const [timerDisplayText, setTimerDisplayText] = useState('');
  const [timerParticipantVisible, setTimerParticipantVisible] = useState(true);

  // Repetition Loop Config
  const [repPhaseAText, setRepPhaseAText] = useState('UP');
  const [repPhaseASecs, setRepPhaseASecs] = useState(4);
  const [repPhaseBText, setRepPhaseBText] = useState('DOWN');
  const [repPhaseBSecs, setRepPhaseBSecs] = useState(4);
  const [repCount, setRepCount] = useState(15);
  const [repVisualCueVisible, setRepVisualCueVisible] = useState(true);
  const [repSpokenCues, setRepSpokenCues] = useState(false);
  const [repPhaseAMediaId, setRepPhaseAMediaId] = useState('');
  const [repPhaseBMediaId, setRepPhaseBMediaId] = useState('');

  // Supporting Audio Config
  const [saMediaId, setSaMediaId] = useState('');
  const [saAssignedSecs, setSaAssignedSecs] = useState(120);
  const [saLoop, setSaLoop] = useState(true);
  const [saVolume, setSaVolume] = useState(0.35);
  const [saDuck, setSaDuck] = useState(true);

  const mediaById = useMemo(
    () => Object.fromEntries(audioAssets.map((a) => [a.id, a])),
    [audioAssets]
  );

  const loadData = useCallback(async () => {
    if (!token || !tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(tenantId);
      const [tplRes, audioRes] = await Promise.all([
        recentIds!==undefined?loadRecentLibraryItems(recentIds,id=>client.getElementTemplate(id)).then(items=>({items,totalPages:1})):client.getElementTemplates({
          folderId: folderId || undefined,
          unfiledOnly: !folderId,
          search: search || undefined,
          elementType: selectedType || undefined,
          includeArchived,
          page,
          limit: 24,
        }),
        client.getMediaAssets({ mediaType: 'AUDIO', limit: 100 }),
      ]);
      setTemplates(tplRes?.items || []);
      setTotalPages(Math.max(1, tplRes?.totalPages || 1));
      const audio=audioRes?.items??[];
      const linkedIds=[...new Set((tplRes?.items??[]).flatMap((tpl:any)=>[tpl.mediaAssetId,tpl.phaseAAudioMediaId,tpl.phaseBAudioMediaId,...(tpl.config?.spokenAssets??[]).map((a:any)=>a.mediaAssetId)]).filter(Boolean))] as string[];
      const missing=linkedIds.filter(id=>!audio.some((a:any)=>a.id===id));
      const resolved=await Promise.all(missing.map(id=>client.getMediaAsset(id).then(r=>r.data??r).catch(()=>null)));
      setAudioAssets([...audio,...resolved.filter(Boolean)]);
    } catch (err: any) {
      setError(err?.message || 'Failed to load element templates');
    } finally {
      setLoading(false);
    }
  }, [token, tenantId, search, selectedType, includeArchived, page, folderId, recentIds]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  const resetForm = (type: ElementType = 'TIMER') => {
    setSpeechConfig({});setSpeechError('');
    setEditingId(null);
    setFormType(type);
    setFormTitle('');
    setFormDescription('');
    setFormTags('');
    setShowInlineTts(false);

    setVoText('');
    setVoMediaId('');
    setVoAudioDurationMs(null);
    setVoAssignedSecs(15);
    setVoVolume(1);
    setVoVisualText('');

    setTimerSecs(30);
    setTimerMode('COUNTDOWN');
    setTimerDisplayText('');
    setTimerParticipantVisible(true);

    setRepPhaseAText('UP');
    setRepPhaseASecs(4);
    setRepPhaseBText('DOWN');
    setRepPhaseBSecs(4);
    setRepCount(15);
    setRepVisualCueVisible(true);
    setRepSpokenCues(false);
    setRepPhaseAMediaId('');
    setRepPhaseBMediaId('');

    setSaMediaId(audioAssets[0]?.id || '');
    setSaAssignedSecs(120);
    setSaLoop(true);
    setSaVolume(0.35);
    setSaDuck(true);
  };

  const openCreate = (type: ElementType = 'TIMER') => {
    resetForm(type);
    setError(null);
    setShowEditor(true);
  };

  const openEdit = (tpl: ElementTemplateRecord) => {
    onOpened?.(tpl.id);
    resetForm(tpl.elementType);
    setSpeechConfig(tpl.config as any);
    setEditingId(tpl.id);
    setFormTitle(tpl.title);
    setFormDescription(tpl.description || '');
    setFormTags((tpl.tags || []).join(', '));

    if (tpl.elementType === 'VOICEOVER') {
      const c = tpl.config as VoiceoverElementConfig;
      setVoText(c.text);
      setVoMediaId(c.mediaAssetId || '');
      setVoAudioDurationMs(c.audioDurationMs ?? null);
      setVoAssignedSecs(Math.max(1, Math.round(c.assignedDurationMs / 1000)));
      setVoVolume(c.volume);
      setVoVisualText(c.visualInstructionText || '');
    } else if (tpl.elementType === 'TIMER') {
      const c = tpl.config as TimerElementConfig;
      setTimerSecs(Math.max(1, Math.round(c.durationMs / 1000)));
      setTimerMode(c.mode);
      setTimerDisplayText(c.displayText || '');
      setTimerParticipantVisible(c.participantScreenVisible);
    } else if (tpl.elementType === 'REPETITION_LOOP') {
      const c = tpl.config as RepetitionLoopElementConfig;
      setRepPhaseAText(c.phaseAText);
      setRepPhaseASecs(c.phaseADurationMs / 1000);
      setRepPhaseBText(c.phaseBText);
      setRepPhaseBSecs(c.phaseBDurationMs / 1000);
      setRepCount(c.repetitions);
      setRepVisualCueVisible(c.visualCueVisible);
      setRepSpokenCues(c.spokenCuesEnabled);
      setRepPhaseAMediaId(c.phaseAAudioMediaId || '');
      setRepPhaseBMediaId(c.phaseBAudioMediaId || '');
    } else if (tpl.elementType === 'SUPPORTING_AUDIO') {
      const c = tpl.config as SupportingAudioElementConfig;
      setSaMediaId(c.mediaAssetId);
      setSaAssignedSecs(Math.max(1, Math.round(c.assignedDurationMs / 1000)));
      setSaLoop(c.loop);
      setSaVolume(c.volume);
      setSaDuck(c.duckDuringVoiceover);
    }

    setError(null);
    setShowEditor(true);
  };

  const handleVoiceoverAudioSelect = (assetId: string) => {
    setVoMediaId(assetId);
    const asset = mediaById[assetId];
    const durMs = getAudioDurationMs(asset);
    setVoAudioDurationMs(durMs);
    if (durMs && durMs > 0) {
      setVoAssignedSecs(Math.max(1, Math.ceil(durMs / 1000)));
    }
    if (!voText && asset?.ttsConfig?.text) {
      setVoText(asset.ttsConfig.text);
    }
  };

  const voiceoverIssues = useMemo(
    () =>
      formType === 'VOICEOVER'
        ? validateVoiceoverTiming(voAssignedSecs * 1000, voAudioDurationMs)
        : [],
    [formType, voAssignedSecs, voAudioDurationMs]
  );

  const repTotalMs = calculateRepetitionLoopTotalMs(
    Math.round(repPhaseASecs * 1000),
    Math.round(repPhaseBSecs * 1000),
    repCount
  );

  const repIssues = useMemo(() => {
    if (formType !== 'REPETITION_LOOP') return [];
    const aMs = repPhaseAMediaId ? getAudioDurationMs(mediaById[repPhaseAMediaId]) : null;
    const bMs = repPhaseBMediaId ? getAudioDurationMs(mediaById[repPhaseBMediaId]) : null;
    return validateRepetitionLoopTiming(RepetitionLoopElementConfigSchema.parse({
      title: formTitle || 'Loop',
      phaseAText: repPhaseAText || 'A',
      phaseADurationMs: Math.round(repPhaseASecs * 1000),
      phaseBText: repPhaseBText || 'B',
      phaseBDurationMs: Math.round(repPhaseBSecs * 1000),
      repetitions: repCount,
      visualCueVisible: repVisualCueVisible,
      spokenCuesEnabled: repSpokenCues,
      phaseAAudioMediaId: repPhaseAMediaId || null,
      phaseAAudioDurationMs: aMs,
      phaseBAudioMediaId: repPhaseBMediaId || null,
      phaseBAudioDurationMs: bMs,
    }));
  }, [
    formType,
    formTitle,
    repPhaseAText,
    repPhaseASecs,
    repPhaseBText,
    repPhaseBSecs,
    repCount,
    repVisualCueVisible,
    repSpokenCues,
    repPhaseAMediaId,
    repPhaseBMediaId,
    mediaById,
  ]);

  useEffect(()=>{if(!showEditor||!token||(formType!=='TIMER'&&formType!=='REPETITION_LOOP'))return;let active=true;const c=getApiClient();c.setAuthToken(token);if(tenantId)c.setTenantId(tenantId);setSpeechError('');void c.getTtsVoices().then(r=>{if(active)setVoices(r.voices??[])}).catch(e=>{if(active)setSpeechError(e.message??'Voice options could not be loaded')});return()=>{active=false}},[showEditor,formType,token,tenantId]);
  const functionalDraft=useMemo(()=>{
    if(formType!=='TIMER'&&formType!=='REPETITION_LOOP')return null;
    try{
      const fields=formType==='TIMER'?{title:formTitle.trim()||'Timer',durationMs:Math.max(1000,Math.round(timerSecs*1000)),mode:timerMode,displayText:timerDisplayText||null,participantScreenVisible:timerParticipantVisible}:{title:formTitle.trim()||'Loop',phaseAText:repPhaseAText||'A',phaseADurationMs:Math.max(500,Math.round(repPhaseASecs*1000)),phaseBText:repPhaseBText||'B',phaseBDurationMs:Math.max(500,Math.round(repPhaseBSecs*1000)),repetitions:Math.max(1,Math.round(repCount)),visualCueVisible:repVisualCueVisible,spokenCuesEnabled:repSpokenCues,phaseAAudioMediaId:repPhaseAMediaId||null,phaseBAudioMediaId:repPhaseBMediaId||null,phaseAAudioDurationMs:getAudioDurationMs(mediaById[repPhaseAMediaId]),phaseBAudioDurationMs:getAudioDurationMs(mediaById[repPhaseBMediaId])};
      const config=functionalTemplateConfig(formType,fields,speechConfig);
      const item=instantiateElementTemplate({newItemId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',templateId:editingId??'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',elementType:formType,config,startMs:0});
      return item.type==='TIMER'||item.type==='REPETITION_LOOP'?item:null;
    }catch{return null}
  },[formType,formTitle,timerSecs,timerMode,timerDisplayText,timerParticipantVisible,repPhaseAText,repPhaseASecs,repPhaseBText,repPhaseBSecs,repCount,repVisualCueVisible,repSpokenCues,repPhaseAMediaId,repPhaseBMediaId,mediaById,speechConfig,editingId]);
  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !tenantId) return;
    if (repIssues.some((i) => i.severity === 'ERROR')) {
      setError('Fix the phase audio duration error before saving.');
      return;
    }

    setSaving(true);
    setError(null);
    setActionSuccess(null);

    try {
      let config: Record<string, unknown> = {};
      if (formType === 'VOICEOVER') {
        config = {
          title: formTitle.trim(),
          text: voText.trim(),
          mediaAssetId: voMediaId || null,
          audioDurationMs: voAudioDurationMs,
          assignedDurationMs: Math.max(1000, Math.round(voAssignedSecs * 1000)),
          volume: voVolume,
          visualInstructionText: voVisualText.trim() || null,
        };
      } else if (formType === 'TIMER') {
        config = {
          title: formTitle.trim(),
          durationMs: Math.max(1000, Math.round(timerSecs * 1000)),
          mode: timerMode,
          displayText: timerDisplayText.trim() || null,
          participantScreenVisible: timerParticipantVisible,
        };
      } else if (formType === 'REPETITION_LOOP') {
        config = {
          title: formTitle.trim(),
          phaseAText: repPhaseAText.trim(),
          phaseADurationMs: Math.max(500, Math.round(repPhaseASecs * 1000)),
          phaseBText: repPhaseBText.trim(),
          phaseBDurationMs: Math.max(500, Math.round(repPhaseBSecs * 1000)),
          repetitions: Math.max(1, Math.round(repCount)),
          visualCueVisible: repVisualCueVisible,
          spokenCuesEnabled: repSpokenCues,
          phaseAAudioMediaId: repSpokenCues && repPhaseAMediaId ? repPhaseAMediaId : null,
          phaseAAudioDurationMs:
            repSpokenCues && repPhaseAMediaId
              ? getAudioDurationMs(mediaById[repPhaseAMediaId])
              : null,
          phaseBAudioMediaId: repSpokenCues && repPhaseBMediaId ? repPhaseBMediaId : null,
          phaseBAudioDurationMs:
            repSpokenCues && repPhaseBMediaId
              ? getAudioDurationMs(mediaById[repPhaseBMediaId])
              : null,
        };
      } else if (formType === 'SUPPORTING_AUDIO') {
        if (!saMediaId) throw new Error('Select an audio file for Supporting Audio.');
        config = {
          title: formTitle.trim(),
          mediaAssetId: saMediaId,
          audioDurationMs: getAudioDurationMs(mediaById[saMediaId]),
          assignedDurationMs: Math.max(1000, Math.round(saAssignedSecs * 1000)),
          loop: saLoop,
          volume: saVolume,
          duckDuringVoiceover: saDuck,
        };
      }

      if(formType==='TIMER'||formType==='REPETITION_LOOP'){
        if(!functionalDraft)throw new Error('Check the timer or repetition loop settings before saving.');
        config=functionalDraft.config;
      }
      const tags = formTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(tenantId);

      if (editingId) {
        await client.updateElementTemplate(editingId, {
          title: formTitle.trim(),
          description: formDescription.trim() || null,
          config,
          tags,
        });
        setActionSuccess(`Updated element template "${formTitle.trim()}".`);
      } else {
        await client.createElementTemplate({
          folderId,
          title: formTitle.trim(),
          description: formDescription.trim() || undefined,
          elementType: formType,
          config,
          tags,
        });
        setActionSuccess(`Created element template "${formTitle.trim()}".`);
      }

      setShowEditor(false);
      if(page===1)await loadData();else setPage(1);
    } catch (err: any) {
      setError(err?.message || 'Failed to save element template');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (id: string) => {
    if (!tenantId) return;
    setError(null);
    setActionSuccess(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(tenantId);
      await client.duplicateElementTemplate(id);
      setActionSuccess('Template duplicated.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to duplicate template');
    }
  };

  const handleArchive = async (id: string) => {
    if (!tenantId) return;
    if (!confirm('Archive this element template?')) return;
    setError(null);
    setActionSuccess(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(tenantId);
      await client.archiveElementTemplate(id);
      setActionSuccess('Template archived.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to archive template');
    }
  };

  const handleRestore = async (id: string) => {
    if (!tenantId) return;
    setError(null);
    setActionSuccess(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(tenantId);
      await client.updateElementTemplate(id, { isArchived: false });
      setActionSuccess('Template restored.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to restore template');
    }
  };

  if (!tenantId) {
    return (
      <div className="rounded-lg border border-stone-200 bg-white p-6 text-sm text-stone-600">
        Select an active institute to manage reusable element templates.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      {recentIds===undefined&&<>      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap flex-1 items-center gap-3">
          <input
            type="text"
            placeholder="Search templates by title, description or tag..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="min-w-[220px] flex-1 rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-sm focus:border-emerald-500 focus:outline-none"
          />

          <select
            value={selectedType}
            onChange={(e) => {
              setPage(1);
              setSelectedType(e.target.value as ElementType | '');
            }}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-sm focus:border-emerald-500 focus:outline-none"
          >
            {ELEMENT_TYPES.map((t) => (
              <option key={t.label} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-xs font-medium text-stone-600">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => {
                setPage(1);
                setIncludeArchived(e.target.checked);
              }}
              className="h-4 w-4 rounded border-stone-300 text-emerald-600"
            />
            Show Archived
          </label>
        </div>

        {canManage && (
          <AddElementAssetMenu onCreate={openCreate}/>
        )}
      </div>

</>}
      {error && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </div>
      )}
      {actionSuccess && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {actionSuccess}
        </div>
      )}

      {/* Template Cards */}
      {loading ? (
        <div className="py-16 text-center text-sm text-stone-500">Loading element templates...</div>
      ) : templates.length === 0 ? (
        <div className="rounded-lg border border-dashed border-stone-300 py-16 text-center">
          <h3 className="text-base font-semibold text-stone-800">{recentIds!==undefined?'No recently opened tools':'No element templates yet'}</h3>
          <p className="mt-1 text-sm text-stone-500">
            {recentIds!==undefined?'Open a tool from a folder to see it here.':'Create reusable Voiceovers, Timers, Repetition Loops, and Supporting Audio templates for future classes.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline" className="text-xs font-semibold">
                    {tpl.elementType.replace('_', ' ')}
                  </Badge>
                  <div className="flex items-center gap-1.5">
                    {tpl.isArchived && (
                      <Badge variant="outline" className="text-xs text-rose-700 border-rose-200">
                        Archived
                      </Badge>
                    )}
                    <span className="rounded bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-800">
                      {formatDurationMs(tpl.defaultDurationMs)}
                    </span>
                  </div>
                </div>

                <h3 className="text-base font-bold text-stone-900">{tpl.title}</h3>
                {tpl.description && (
                  <p className="text-xs text-stone-500 line-clamp-2">{tpl.description}</p>
                )}

                <div className="rounded-md bg-stone-50 p-2.5 text-xs text-stone-700">
                  {tpl.elementType === 'VOICEOVER' && (
                    <p className="line-clamp-2 italic">“{(tpl.config as VoiceoverElementConfig).text}”</p>
                  )}
                  {tpl.elementType === 'TIMER' && (
                    <p>
                      {(tpl.config as TimerElementConfig).mode === 'COUNTDOWN' ? 'Countdown' : 'Count-up'}
                      {(tpl.config as TimerElementConfig).displayText ? ` · ${(tpl.config as TimerElementConfig).displayText}` : ''}
                    </p>
                  )}
                  {tpl.elementType === 'REPETITION_LOOP' && (
                    <p>
                      {(tpl.config as RepetitionLoopElementConfig).phaseAText} ({(tpl.config as RepetitionLoopElementConfig).phaseADurationMs / 1000}s) ↔{' '}
                      {(tpl.config as RepetitionLoopElementConfig).phaseBText} ({(tpl.config as RepetitionLoopElementConfig).phaseBDurationMs / 1000}s) ×{' '}
                      {(tpl.config as RepetitionLoopElementConfig).repetitions} reps
                    </p>
                  )}
                  {tpl.elementType === 'SUPPORTING_AUDIO' && (
                    <p>
                      {(tpl.config as SupportingAudioElementConfig).loop ? 'Looping' : 'Single Play'} ·{' '}
                      Vol {Math.round((tpl.config as SupportingAudioElementConfig).volume * 100)}%
                    </p>
                  )}
                </div>

                {tpl.tags?.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {tpl.tags.map((tag, i) => (
                      <span key={i} className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
                <Button size="sm" variant="outline" onClick={() => {onOpened?.(tpl.id);setPreviewTemplate(tpl)}}>
                  Preview
                </Button>
                {canManage && (
                  <div className="flex items-center gap-2 text-xs"><MediaItemFolderMenu itemId={tpl.id} title={tpl.title} folderId={(tpl as any).folderId} category="ELEMENTS" kind="element" token={token} tenantId={tenantId} onMoved={()=>void loadData()}/>
                    <button type="button" onClick={() => openEdit(tpl)} className="font-medium text-stone-600 hover:text-emerald-700">
                      Edit
                    </button>
                    <button type="button" onClick={() => void handleDuplicate(tpl.id)} className="font-medium text-stone-600 hover:text-emerald-700">
                      Duplicate
                    </button>
                    {tpl.isArchived ? (
                      <button type="button" onClick={() => void handleRestore(tpl.id)} className="font-medium text-emerald-700 hover:underline">
                        Restore
                      </button>
                    ) : (
                      <button type="button" onClick={() => void handleArchive(tpl.id)} className="text-stone-400 hover:text-rose-600">
                        Archive
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-stone-200 pt-4 text-xs text-stone-500">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewTemplate && (
        <ElementPreviewModal
          template={previewTemplate}
          mediaById={mediaById}
          onClose={() => setPreviewTemplate(null)}
        />
      )}

      {/* Create / Edit Template Dialog */}
      {showEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-4">
              <h2 className="text-lg font-bold text-stone-900">
                {editingId ? 'Edit Element Template' : 'Create Reusable Element Template'}
              </h2>
              <button type="button" onClick={() => setShowEditor(false)} className="text-stone-400 hover:text-stone-600">✕</button>
            </div>

            <form onSubmit={handleSaveTemplate} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Element Type</label>
                  <select
                    disabled={Boolean(editingId)}
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as ElementType)}
                    className="w-full rounded border border-stone-300 p-2 text-sm disabled:bg-stone-100"
                  >
                    <option value="VOICEOVER">Voiceover</option>
                    <option value="TIMER">Timer</option>
                    <option value="REPETITION_LOOP">Two-Ended Repetition Loop</option>
                    <option value="SUPPORTING_AUDIO">Supporting Audio</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Template Title *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. 15-Rep Dynamic Flow (UP/DOWN)"
                    className="w-full rounded border border-stone-300 p-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Description</label>
                  <input
                    type="text"
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Optional usage notes"
                    className="w-full rounded border border-stone-300 p-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Tags (comma-separated)</label>
                  <input
                    type="text"
                    value={formTags}
                    onChange={(e) => setFormTags(e.target.value)}
                    placeholder="e.g. warmup, breathing, rest"
                    className="w-full rounded border border-stone-300 p-2 text-sm"
                  />
                </div>
              </div>

              {/* Type-specific Fields */}
              {formType === 'VOICEOVER' && (
                <div className="space-y-4 rounded-lg border border-stone-200 bg-stone-50 p-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Instruction Text *</label>
                    <textarea
                      rows={3}
                      required
                      value={voText}
                      onChange={(e) => setVoText(e.target.value)}
                      placeholder="Spoken guidance text..."
                      className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold uppercase text-stone-600">
                        Audio Asset (Uploaded or TTS-Generated)
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowInlineTts((v) => !v)}
                        className="text-xs font-semibold text-emerald-700 hover:underline"
                      >
                        {showInlineTts ? 'Hide Voiceover Studio' : '+ Generate TTS Audio Inline'}
                      </button>
                    </div>
                    <select
                      value={voMediaId}
                      onChange={(e) => handleVoiceoverAudioSelect(e.target.value)}
                      className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                    >
                      <option value="">None (Script only)</option>
                      {audioAssets.map((a) => {
                        const d = getAudioDurationMs(a);
                        return (
                          <option key={a.id} value={a.id}>
                            {a.title} {d ? `(${(d / 1000).toFixed(1)}s)` : ''} {a.sourceKind === 'TTS_GENERATED' ? '[TTS]' : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {showInlineTts && (
                    <div className="rounded-lg border border-emerald-200 bg-white p-4">
                      <VoiceoverStudioPanel
                        token={token}
                        tenantId={tenantId}
                        canManage={canManage}
                        compact
                        initialTitle={formTitle}
                        initialText={voText}
                        saveLabel="Save & Attach Audio"
                        onSaved={(asset) => {
                          setAudioAssets((prev) => [asset, ...prev.filter((p) => p.id !== asset.id)]);
                          const durMs = getAudioDurationMs(asset);
                          setVoMediaId(asset.id);
                          setVoAudioDurationMs(durMs);
                          if (durMs) setVoAssignedSecs(Math.max(1, Math.ceil(durMs / 1000)));
                          if (asset.ttsConfig?.text && !voText.trim()) setVoText(asset.ttsConfig.text);
                          setShowInlineTts(false);
                        }}
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                        Assigned Duration (Seconds) *
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          required
                          min={1}
                          max={3600}
                          value={voAssignedSecs}
                          onChange={(e) => setVoAssignedSecs(Number(e.target.value))}
                          className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                        />
                        {voAudioDurationMs && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setVoAssignedSecs(Math.max(1, Math.ceil(voAudioDurationMs / 1000)))}
                          >
                            Match Audio Duration
                          </Button>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-stone-500">
                        Actual Audio: {voAudioDurationMs ? `${(voAudioDurationMs / 1000).toFixed(1)}s` : 'Not selected'}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                        Volume: {Math.round(voVolume * 100)}%
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={voVolume}
                        onChange={(e) => setVoVolume(Number(e.target.value))}
                        className="mt-2 w-full accent-emerald-600"
                      />
                    </div>
                  </div>

                  {voiceoverIssues.map((issue) => (
                    <div key={issue.code} className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                      {issue.message}
                    </div>
                  ))}

                  <div>
                    <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                      Optional Visual Instruction Text (Participant Screen)
                    </label>
                    <input
                      type="text"
                      value={voVisualText}
                      onChange={(e) => setVoVisualText(e.target.value)}
                      placeholder="Short visual cue shown on screen"
                      className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                    />
                  </div>
                </div>
              )}

              {formType === 'TIMER' && (
                <div className="space-y-4 rounded-lg border border-stone-200 bg-stone-50 p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                        Duration (Seconds) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={7200}
                        value={timerSecs}
                        onChange={(e) => setTimerSecs(Number(e.target.value))}
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Mode</label>
                      <select
                        value={timerMode}
                        onChange={(e) => setTimerMode(e.target.value as 'COUNTDOWN' | 'COUNT_UP')}
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      >
                        <option value="COUNTDOWN">Countdown</option>
                        <option value="COUNT_UP">Count-up</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                      Optional Display Label
                    </label>
                    <input
                      type="text"
                      value={timerDisplayText}
                      onChange={(e) => setTimerDisplayText(e.target.value)}
                      placeholder="e.g. Rest & Breathe"
                      className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-sm text-stone-700">
                    <input
                      type="checkbox"
                      checked={timerParticipantVisible}
                      onChange={(e) => setTimerParticipantVisible(e.target.checked)}
                      className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                    />
                    Visible on participant screen
                  </label>
                </div>
              )}

              {formType === 'REPETITION_LOOP' && (
                <div className="space-y-4 rounded-lg border border-stone-200 bg-stone-50 p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Phase A Text *</label>
                      <input
                        type="text"
                        required
                        value={repPhaseAText}
                        onChange={(e) => setRepPhaseAText(e.target.value)}
                        placeholder="e.g. UP / INHALE / LEFT"
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Phase A Duration (Seconds) *</label>
                      <input
                        type="number"
                        required
                        min={0.5}
                        max={600}
                        step={0.5}
                        value={repPhaseASecs}
                        onChange={(e) => setRepPhaseASecs(Number(e.target.value))}
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Phase B Text *</label>
                      <input
                        type="text"
                        required
                        value={repPhaseBText}
                        onChange={(e) => setRepPhaseBText(e.target.value)}
                        placeholder="e.g. DOWN / EXHALE / RIGHT"
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Phase B Duration (Seconds) *</label>
                      <input
                        type="number"
                        required
                        min={0.5}
                        max={600}
                        step={0.5}
                        value={repPhaseBSecs}
                        onChange={(e) => setRepPhaseBSecs(Number(e.target.value))}
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Repetitions *</label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={500}
                        value={repCount}
                        onChange={(e) => setRepCount(Number(e.target.value))}
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950">
                      <span className="block uppercase font-semibold text-emerald-700">Calculated Total Duration</span>
                      <strong className="text-lg">{(repTotalMs / 1000).toFixed(1)}s</strong> ({formatDurationMs(repTotalMs)})
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2 text-sm text-stone-700">
                      <input
                        type="checkbox"
                        checked={repVisualCueVisible}
                        onChange={(e) => setRepVisualCueVisible(e.target.checked)}
                        className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                      />
                      Show visual phase cues
                    </label>
                    <label className="flex items-center gap-2 text-sm text-stone-700">
                      <input
                        type="checkbox"
                        checked={repSpokenCues}
                        onChange={(e) => setRepSpokenCues(e.target.checked)}
                        className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                      />
                      Enable spoken phase cues (pre-generated / uploaded audio)
                    </label>
                  </div>

                  {repSpokenCues && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-stone-200 pt-3">
                      <div>
                        <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Phase A Audio</label>
                        <select
                          value={repPhaseAMediaId}
                          onChange={(e) => setRepPhaseAMediaId(e.target.value)}
                          className="w-full rounded border border-stone-300 bg-white p-2 text-xs"
                        >
                          <option value="">None</option>
                          {audioAssets.map((a) => {
                            const d = getAudioDurationMs(a);
                            return (
                              <option key={a.id} value={a.id}>
                                {a.title} {d ? `(${(d / 1000).toFixed(1)}s)` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Phase B Audio</label>
                        <select
                          value={repPhaseBMediaId}
                          onChange={(e) => setRepPhaseBMediaId(e.target.value)}
                          className="w-full rounded border border-stone-300 bg-white p-2 text-xs"
                        >
                          <option value="">None</option>
                          {audioAssets.map((a) => {
                            const d = getAudioDurationMs(a);
                            return (
                              <option key={a.id} value={a.id}>
                                {a.title} {d ? `(${(d / 1000).toFixed(1)}s)` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>
                  )}

                  {repIssues.map((issue) => (
                    <div
                      key={issue.code}
                      className={`rounded-md border p-3 text-xs ${
                        issue.severity === 'ERROR'
                          ? 'border-rose-300 bg-rose-50 text-rose-800'
                          : 'border-amber-300 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {issue.message}
                    </div>
                  ))}
                </div>
              )}

              {(formType==='TIMER'||formType==='REPETITION_LOOP')&&<div className="rounded-lg border border-emerald-200 bg-white p-4">{speechError&&<p role="alert" className="mb-2 text-xs text-rose-700">{speechError}</p>}{functionalDraft?<SpokenFunctionalInspector item={functionalDraft} token={token} tenantId={tenantId} voices={voices} assets={audioAssets} onChange={next=>{setSpeechConfig(next.config as any);if(next.type==='REPETITION_LOOP')setRepSpokenCues(next.config.spokenCuesEnabled)}} onAssetSaved={acceptSpeechAsset}/>:<p className="text-xs text-amber-700">Enter valid durations and repetitions to generate speech.</p>}</div>}
              {formType === 'SUPPORTING_AUDIO' && (
                <div className="space-y-4 rounded-lg border border-stone-200 bg-stone-50 p-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Audio Asset *</label>
                    <select
                      required
                      value={saMediaId}
                      onChange={(e) => setSaMediaId(e.target.value)}
                      className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                    >
                      <option value="">Select audio file...</option>
                      {audioAssets.map((a) => {
                        const d = getAudioDurationMs(a);
                        return (
                          <option key={a.id} value={a.id}>
                            {a.title} {d ? `(${(d / 1000).toFixed(1)}s)` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                        Assigned Duration (Seconds) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={14400}
                        value={saAssignedSecs}
                        onChange={(e) => setSaAssignedSecs(Number(e.target.value))}
                        className="w-full rounded border border-stone-300 bg-white p-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">
                        Volume: {Math.round(saVolume * 100)}%
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={saVolume}
                        onChange={(e) => setSaVolume(Number(e.target.value))}
                        className="mt-2 w-full accent-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2 text-sm text-stone-700">
                      <input
                        type="checkbox"
                        checked={saLoop}
                        onChange={(e) => setSaLoop(e.target.checked)}
                        className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                      />
                      Loop audio across assigned duration
                    </label>
                    <label className="flex items-center gap-2 text-sm text-stone-700">
                      <input
                        type="checkbox"
                        checked={saDuck}
                        onChange={(e) => setSaDuck(e.target.checked)}
                        className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                      />
                      Duck volume during Voiceover playback
                    </label>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t">
                <Button type="button" variant="outline" onClick={() => setShowEditor(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Save Template'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
