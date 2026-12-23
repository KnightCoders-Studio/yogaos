'use client';

import { useEffect, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import { FormModal } from './form-modal';
import { inputStyle } from '../lib/institute-api';

type Photo = { id: string; title: string; url: string };

/** Pick a photo of this purpose (or any photo) from the Media Library, or upload one from this device (it is kept in the library too). */
export function PhotoPicker({ token, tenant, purpose, onPick, onClose }: { token: string; tenant: string; purpose: 'PRODUCT' | 'WEBSITE'; onPick: (url: string) => void; onClose: () => void }) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const client = () => { const c = getApiClient(); c.setAuthToken(token); c.setTenantId(tenant); return c; };

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => client().getMediaAssets({ mediaType: 'IMAGE', purpose: all ? undefined : purpose, search: search.trim() || undefined, limit: 60 })
      .then((res: any) => {
        const rows: any[] = Array.isArray(res?.assets) ? res.assets : Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
        if (alive) setPhotos(rows.filter((r) => r?.url).map((r) => ({ id: r.id, title: r.title || r.fileName || 'Studio image', url: r.url })));
      })
      .catch(() => { if (alive) setPhotos([]); }), search ? 250 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [token, tenant, purpose, search, all]);

  const upload = async (file: File) => {
    setUploading(true); setError('');
    try {
      const c = client();
      const up = await c.uploadMediaFileMultipart({ file, mediaType: 'IMAGE' });
      await c.createMediaAsset({
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Studio photo', mediaType: 'IMAGE', purpose,
        fileName: up.fileName, fileSize: up.fileSize, mimeType: up.mimeType, storageKey: up.storageKey, url: up.url, sha256Hash: up.sha256Hash,
      } as Parameters<typeof c.createMediaAsset>[0]);
      onPick(up.url);
    } catch (e) { setError(e instanceof Error && e.message ? e.message : 'The photo could not be uploaded.'); setUploading(false); }
  };

  return <FormModal title="Choose a photo" error={error} onClose={onClose}>
    <label className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 p-5 text-center text-sm font-semibold text-emerald-900 focus-within:ring-2 focus-within:ring-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
      <UploadCloud className="h-6 w-6" aria-hidden />
      {uploading ? 'Uploading…' : 'Upload a photo from this device'}
      <span className="text-xs font-normal">JPG, PNG or WebP, up to 10 MB</span>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
    </label>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <input aria-label="Search photos" placeholder="Search photos by name" value={search} onChange={(e) => setSearch(e.target.value)} className={`${inputStyle} min-w-[12rem] flex-1`} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="h-4 w-4 accent-emerald-700" />Show all photos</label>
    </div>
    {photos === null ? <p className="py-10 text-center text-xs text-stone-500">Loading media library…</p>
      : !photos.length ? <p className="py-10 text-center text-xs text-stone-500">{search.trim() ? 'No photo with this name.' : 'Photos you upload will also appear here for next time.'}</p>
        : <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{photos.map((p) => <button key={p.id} type="button" disabled={uploading} onClick={() => onPick(p.url)} className="overflow-hidden rounded-xl border border-stone-200 text-left hover:border-emerald-600 dark:border-stone-700"><img src={p.url} alt={p.title} className="h-28 w-full object-cover" /><p className="truncate p-2 text-[11px] font-medium">{p.title}</p></button>)}</div>}
  </FormModal>;
}
