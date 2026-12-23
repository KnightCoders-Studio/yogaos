'use client';

import { useEffect, useState } from 'react';
import { FileText, Film, Music, UploadCloud, X } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import { FormModal } from './form-modal';
import { buttonStyle, inputStyle, secondaryStyle } from '../lib/institute-api';

type Kind = 'DOCUMENT' | 'VIDEO' | 'AUDIO';
type LessonFile = { id: string; title: string };
type Row = LessonFile & { fileSize: number };
const KINDS: Record<Kind, { label: string; icon: typeof FileText; accept: string; limit: string }> = {
  DOCUMENT: { label: 'PDF', icon: FileText, accept: 'application/pdf', limit: 'PDF, up to 20 MB' },
  VIDEO: { label: 'Video', icon: Film, accept: 'video/mp4,video/webm,video/quicktime', limit: 'MP4, WebM or MOV, up to 150 MB' },
  AUDIO: { label: 'Audio', icon: Music, accept: 'audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/webm', limit: 'MP3, M4A, WAV or OGG, up to 50 MB' },
};
const PAGE = 20;
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The one file of a lesson. Lists only teaching files, never product or website photos; the id goes into the form field `name`. */
export function LessonFilePicker({ token, tenantId, name, initial }: { token: string; tenantId: string; name: string; initial: LessonFile | null }) {
  const [file, setFile] = useState(initial);
  const [open, setOpen] = useState(false);
  return <div className="text-sm font-medium">
    <span>PDF, video or audio</span>
    <input type="hidden" name={name} value={file?.id ?? ''} />
    <div className="mt-1 flex gap-1">
      <button type="button" onClick={() => setOpen(true)} className={`${secondaryStyle} min-h-[40px] min-w-0 flex-1`}><span className="truncate">{file?.title ?? 'Choose file'}</span></button>
      {file && <button type="button" aria-label="Remove file" title="Remove file" onClick={() => setFile(null)} className={`${secondaryStyle} min-h-[40px] shrink-0`}><X size={16} aria-hidden /></button>}
    </div>
    {open && <Chooser token={token} tenantId={tenantId} onClose={() => setOpen(false)} onPick={(f) => { setFile(f); setOpen(false); }} />}
  </div>;
}

function Chooser({ token, tenantId, onPick, onClose }: { token: string; tenantId: string; onPick: (file: LessonFile) => void; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>('DOCUMENT');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ rows: Row[]; pages: number } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const client = () => { const c = getApiClient(); c.setAuthToken(token); c.setTenantId(tenantId); return c; };

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      client().getMediaAssets({ purpose: 'TEACHING', mediaType: kind, mediaStatus: 'READY', search: search.trim() || undefined, page, limit: PAGE })
        .then((r: { items: Row[]; totalPages: number }) => { if (alive) { setResult({ rows: r.items, pages: r.totalPages }); setError(''); } })
        .catch((e) => { if (alive) { setResult({ rows: [], pages: 1 }); setError(e instanceof Error ? e.message : 'Files could not be loaded'); } });
    }, search ? 250 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [token, tenantId, kind, search, page]);

  const upload = async (picked: File) => {
    setProgress(0); setError('');
    try {
      const c = client(), up = await c.uploadMediaFileMultipart({ file: picked, mediaType: kind, onProgress: setProgress });
      const title = (picked.name.replace(/\.[^.]+$/, '').trim() || KINDS[kind].label).slice(0, 200);
      const saved = await c.createMediaAsset({
        title: title.length < 2 ? `${title} ${KINDS[kind].label}` : title, mediaType: kind, purpose: 'TEACHING', fileName: up.fileName, fileSize: up.fileSize, mimeType: up.mimeType,
        storageKey: up.storageKey, url: up.url, sha256Hash: up.sha256Hash, durationSeconds: up.durationSeconds, metadata: up.durationMs ? { durationMs: up.durationMs } : undefined,
      });
      onPick({ id: saved.id, title: saved.title });
    } catch (e) { setError(e instanceof Error && e.message ? e.message : 'The file could not be uploaded.'); setProgress(null); }
  };

  const { icon: Icon, label, accept, limit } = KINDS[kind], busy = progress !== null;
  return <FormModal title="Choose a lesson file" subtitle="Only teaching files are shown here." error={error} onClose={onClose}>
    <div className="space-y-4">
      <div role="group" aria-label="Type of file" className="flex flex-wrap gap-2">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" aria-pressed={kind === k} disabled={busy} onClick={() => { if (k === kind) return; setKind(k); setPage(1); setResult(null); setError(''); }} className={kind === k ? buttonStyle : secondaryStyle}>{KINDS[k].label}</button>)}</div>
      <input aria-label="Search files" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={inputStyle} />
      {!result ? <p className="py-6 text-center text-sm text-stone-500">Loading files…</p>
        : !result.rows.length ? <p className="py-6 text-center text-sm text-stone-500">{search.trim() ? 'No file with this name.' : `No ${label === 'PDF' ? 'PDF' : label.toLowerCase()} yet. Upload the first one below.`}</p>
          : <ul className="divide-y divide-stone-200 dark:divide-stone-800">{result.rows.map((f) => <li key={f.id}><button type="button" disabled={busy} onClick={() => onPick({ id: f.id, title: f.title })} className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-stone-100 dark:hover:bg-stone-800"><Icon size={18} className="shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden /><span className="min-w-0 flex-1 truncate font-medium">{f.title}</span><span className="shrink-0 text-xs text-stone-500">{size(f.fileSize)}</span></button></li>)}</ul>}
      {result && result.pages > 1 && <div className="flex items-center justify-between text-sm"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={secondaryStyle}>Previous</button><span>{page} of {result.pages}</span><button type="button" disabled={page >= result.pages} onClick={() => setPage(page + 1)} className={secondaryStyle}>Next</button></div>}
      <label className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 p-4 text-center text-sm font-semibold text-emerald-900 focus-within:ring-2 focus-within:ring-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 ${busy ? 'pointer-events-none opacity-60' : ''}`}>
        <UploadCloud className="h-6 w-6" aria-hidden />{busy ? `Uploading… ${progress}%` : `Upload new ${label === 'PDF' ? 'PDF' : label.toLowerCase()}`}
        <span className="text-xs font-normal">{limit}</span>
        <input type="file" accept={accept} disabled={busy} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
      </label>
    </div>
  </FormModal>;
}
