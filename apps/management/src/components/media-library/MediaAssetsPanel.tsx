'use client';
import {loadRecentLibraryItems} from '../../lib/recent-library-items';


import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getApiClient } from '@yogaos/api-client';
import { Button, Badge } from '@yogaos/ui';
import {MediaItemFolderMenu} from './MediaItemFolderMenu';
import type { MediaPurpose, MediaSourceKind, MediaType } from '@yogaos/contracts';

const MEDIA_TYPES: { label: string; value: MediaType | '' }[] = [
  { label: 'All Media Types', value: '' },
  { label: 'Images', value: 'IMAGE' },
  { label: 'Videos', value: 'VIDEO' },
  { label: 'Audio Tracks', value: 'AUDIO' },
  { label: 'Documents / PDFs', value: 'DOCUMENT' },
];

const SOURCE_KINDS: { label: string; value: MediaSourceKind | '' }[] = [
  { label: 'All Sources', value: '' },
  { label: 'Uploaded Files', value: 'UPLOAD' },
  { label: 'TTS Voiceovers', value: 'TTS_GENERATED' },
  { label: 'External URLs', value: 'EXTERNAL_URL' },
];

const PURPOSES: Record<MediaPurpose, string> = { TEACHING: 'Teaching (syllabus and sequences)', PRODUCT: 'Products', WEBSITE: 'Website' };
/** A list without folders that holds one type of file. */
export type MediaCollection = { purpose: MediaPurpose; mediaType: MediaType };

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(item: any): string | null {
  const metaMs = Number(item?.metadata?.durationMs);
  const secs = Number.isFinite(metaMs) && metaMs > 0
    ? Math.round(metaMs / 1000)
    : item?.durationSeconds;
  if (!secs || secs <= 0) return null;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return mins > 0 ? `${mins}:${String(rem).padStart(2, '0')}` : `${rem}s`;
}

export function MediaAssetsPanel({
  token,
  tenantId,
  canManage,
  refreshSignal = 0,
  folderId = null,
  libraryCategory,
  collection,
  recentIds,
  onOpened,
}: {
  token: string;
  tenantId: string | null;
  canManage: boolean;
  refreshSignal?: number;
  folderId?: string | null;
  libraryCategory?: 'VISUALS'|'VOICEOVERS'|'SUPPORTING_AUDIO';
  collection?: MediaCollection;
  recentIds?:string[];
  onOpened?:(id:string)=>void;
}) {
  const lastRefresh=useRef(refreshSignal);
  const [mediaList, setMediaList] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedMediaType, setSelectedMediaType] = useState<MediaType | ''>('');
  const [selectedSourceKind, setSelectedSourceKind] = useState<MediaSourceKind | ''>('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  // Modals
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [previewMedia, setPreviewMedia] = useState<any | null>(null);
  const [editingMedia, setEditingMedia] = useState<any | null>(null);
  const [replacingMedia, setReplacingMedia] = useState<any | null>(null);

  // Upload Form
  const [uploadSource, setUploadSource] = useState<'file' | 'url'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastePreviewUrl, setPastePreviewUrl] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mediaType, setMediaType] = useState<MediaType>(collection?.mediaType??(libraryCategory==='VOICEOVERS'||libraryCategory==='SUPPORTING_AUDIO'?'AUDIO':'IMAGE'));
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState<number>(1024 * 500);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [url, setUrl] = useState('');
  const [durationSeconds, setDurationSeconds] = useState<number | ''>('');

  // Edit Form
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPurpose, setEditPurpose] = useState<MediaPurpose>('TEACHING');
  const [savingEdit, setSavingEdit] = useState(false);

  // Replace Form
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replacingBusy, setReplacingBusy] = useState(false);

  const fetchMedia = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      if(recentIds!==undefined){
        const [rows,folders]=await Promise.all([loadRecentLibraryItems(recentIds,id=>client.getMediaAsset(id)),libraryCategory?client.getMediaFolders(libraryCategory):Promise.resolve([])]);
        const matches=rows.filter(row=>row.folderId?folders.some(f=>f.id===row.folderId):libraryCategory==='VISUALS'?['IMAGE','VIDEO'].includes(row.mediaType):row.mediaType==='AUDIO'&&(libraryCategory==='VOICEOVERS'?row.sourceKind==='TTS_GENERATED':row.sourceKind!=='TTS_GENERATED'));
        setMediaList(matches);setTotalPages(1);setTotal(matches.length);return;
      }
      const res = await client.getMediaAssets({
        folderId: folderId || undefined,
        unfiledOnly: !folderId && !collection,
        // An opened folder shows everything the studio put in it.
        purpose: collection?.purpose ?? (folderId ? undefined : 'TEACHING'),
        libraryCategory,
        search: search || undefined,
        mediaType: collection?.mediaType ?? (selectedMediaType || undefined),
        sourceKind: selectedSourceKind || undefined,
        page,
        limit: 24,
      });
      setMediaList(res?.items || []);
      setTotalPages(Math.max(1, res?.totalPages || 1));
      setTotal(res?.total || 0);
    } catch (err: any) {
      setError(err?.message || 'Failed to load media assets');
    } finally {
      setLoading(false);
    }
  }, [token, tenantId, search, selectedMediaType, selectedSourceKind, page, folderId, libraryCategory, collection, recentIds]);

  useEffect(() => {
    if(lastRefresh.current!==refreshSignal){lastRefresh.current=refreshSignal;if(page!==1){setPage(1);return}}
    void fetchMedia();
  }, [fetchMedia, refreshSignal, page]);

  useEffect(() => {
    if (!selectedFile || !selectedFile.type.startsWith('image/')) {
      setPastePreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setPastePreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedFile]);

  const handleFilePick = (file: File | null) => {
    setPasteError(null);
    setSelectedFile(file);
    if (!file) return;
    setFileName(file.name);
    setFileSize(file.size);
    setMimeType(file.type || 'application/octet-stream');
    if (!title) {
      setTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
    if (collection) return;
    if (file.type.startsWith('image/')) setMediaType('IMAGE');
    else if (file.type.startsWith('video/')) setMediaType('VIDEO');
    else if (file.type.startsWith('audio/')) setMediaType('AUDIO');
  };

  const acceptClipboardBlob = (blob: Blob, rawName?: string) => {
    const mime = blob.type || 'image/png';
    const ext = mime.split('/')[1]?.replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'png';
    const name = rawName && rawName !== 'image.png' ? rawName : `pasted-visual-${Date.now()}.${ext}`;
    const file = blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: mime });
    handleFilePick(file);
  };

  const handlePasteFromEvent = (e: React.ClipboardEvent) => {
    if (uploadSource !== 'file') return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/') || item.type.startsWith('audio/'))) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          acceptClipboardBlob(file, file.name);
          return;
        }
      }
    }
  };

  const handleClipboardReadClick = async () => {
    setPasteError(null);
    if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
      setPasteError('Direct clipboard button unsupported in this browser. Click the paste box below and press Ctrl+V.');
      return;
    }
    try {
      const clipItems = await navigator.clipboard.read();
      for (const clipItem of clipItems) {
        const mediaMime = clipItem.types.find((t) => t.startsWith('image/') || t.startsWith('video/') || t.startsWith('audio/'));
        if (mediaMime) {
          const blob = await clipItem.getType(mediaMime);
          acceptClipboardBlob(blob);
          return;
        }
      }
      setPasteError('No image or media found in clipboard. Copy an image first, then paste.');
    } catch {
      setPasteError('Clipboard access blocked. Click the paste box below and press Ctrl+V.');
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    setActionSuccess(null);

    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);

      let finalFileName = fileName;
      let finalFileSize = Number(fileSize);
      let finalMimeType = mimeType;
      let finalStorageKey = `studios/${tenantId || 'shared'}/${mediaType.toLowerCase()}s/${Date.now()}-${fileName}`;
      let finalUrl = url;
      let finalSha256: string | undefined;
      let finalDurationSeconds = durationSeconds ? Number(durationSeconds) : undefined;
      let finalDurationMs: number | null = null;

      if (uploadSource === 'file') {
        if (!selectedFile) {
          throw new Error('Please choose a file from your device or switch to External URL.');
        }
        const uploaded = await client.uploadMediaFileMultipart({
          file: selectedFile,
          mediaType,
          onProgress: (pct) => setUploadProgress(pct),
        });
        finalFileName = uploaded.fileName;
        finalFileSize = uploaded.fileSize;
        finalMimeType = uploaded.mimeType;
        finalStorageKey = uploaded.storageKey;
        finalUrl = uploaded.url;
        finalSha256 = uploaded.sha256Hash;
        if (uploaded.durationSeconds) finalDurationSeconds = uploaded.durationSeconds;
        if (uploaded.durationMs) finalDurationMs = uploaded.durationMs;
      }

      await client.createMediaAsset({
        folderId,
        title: title.trim(),
        description: description.trim() || undefined,
        mediaType,
        fileName: finalFileName,
        fileSize: finalFileSize,
        mimeType: finalMimeType,
        storageKey: finalStorageKey,
        url: finalUrl,
        sha256Hash: finalSha256,
        durationSeconds: finalDurationSeconds,
        sourceKind: uploadSource === 'file' ? 'UPLOAD' : 'EXTERNAL_URL',
        purpose: collection?.purpose ?? 'TEACHING',
        metadata: finalDurationMs ? { durationMs: finalDurationMs } : undefined,
      });

      setActionSuccess(`Media asset "${title.trim()}" uploaded & registered.`);
      setShowUploadModal(false);
      setSelectedFile(null);
      setTitle('');
      setDescription('');
      setUrl('');
      setDurationSeconds('');
      setUploadProgress(0);
      if(page===1)await fetchMedia();else setPage(1);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload media asset');
    } finally {
      setUploading(false);
    }
  };

  const openEdit = (item: any, e: React.MouseEvent) => {
    e.stopPropagation();
    onOpened?.(item.id);
    setEditingMedia(item);
    setEditTitle(item.title || '');
    setEditDescription(item.description || '');
    setEditPurpose(item.purpose ?? 'TEACHING');
    setError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMedia) return;
    setSavingEdit(true);
    setError(null);
    setActionSuccess(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      await client.updateMediaAsset(editingMedia.id, {
        title: editTitle.trim(),
        description: editDescription.trim(),
        purpose: editPurpose,
      });
      setActionSuccess(`Updated "${editTitle.trim()}".`);
      setEditingMedia(null);
      await fetchMedia();
    } catch (err: any) {
      setError(err?.message || 'Failed to update media asset');
    } finally {
      setSavingEdit(false);
    }
  };

  const openDocument = async (item: any) => {
    // Open the tab now: browsers block pop-ups opened after a wait.
    const tab = window.open('', '_blank');
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      const link = URL.createObjectURL(await client.getMediaDocument(item.id));
      if (tab) tab.location.href = link; else window.location.href = link;
      setTimeout(() => URL.revokeObjectURL(link), 60_000);
    } catch (err: any) {
      tab?.close();
      setPreviewMedia(null);
      setError(err?.message || 'This file could not be opened.');
    }
  };

  const openReplace = (item: any, e: React.MouseEvent) => {
    e.stopPropagation();
    setReplacingMedia(item);
    setReplaceFile(null);
    setUploadProgress(0);
    setError(null);
  };

  const handleReplaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replacingMedia || !replaceFile) return;
    setReplacingBusy(true);
    setUploadProgress(0);
    setError(null);
    setActionSuccess(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      const uploaded = await client.uploadMediaFileMultipart({
        file: replaceFile,
        mediaType: replacingMedia.mediaType,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await client.replaceMediaAsset(replacingMedia.id, {
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        mimeType: uploaded.mimeType,
        storageKey: uploaded.storageKey,
        url: uploaded.url,
        sha256Hash: uploaded.sha256Hash,
        durationSeconds: uploaded.durationSeconds,
      });
      setActionSuccess(`Replaced file for "${replacingMedia.title}".`);
      setReplacingMedia(null);
      setReplaceFile(null);
      await fetchMedia();
    } catch (err: any) {
      setError(err?.message || 'Failed to replace media file');
    } finally {
      setReplacingBusy(false);
    }
  };

  const handleArchive = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to archive this media asset?')) return;
    setError(null);
    setActionSuccess(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      if (tenantId) client.setTenantId(tenantId);
      await client.archiveMediaAsset(id);
      setActionSuccess('Media asset archived.');
      if (previewMedia?.id === id) setPreviewMedia(null);
      await fetchMedia();
    } catch (err: any) {
      setError(err?.message || 'Failed to archive media asset');
    }
  };

  return (
    <div className="space-y-5">
      {recentIds===undefined&&<>      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap flex-1 items-center gap-3">
          <input
            type="text"
            placeholder="Search by title, description or filename..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="min-w-[220px] flex-1 rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-sm focus:border-emerald-500 focus:outline-none"
          />

          {!collection && <><select
            value={selectedMediaType}
            onChange={(e) => {
              setPage(1);
              setSelectedMediaType(e.target.value as MediaType | '');
            }}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-sm focus:border-emerald-500 focus:outline-none"
          >
            {MEDIA_TYPES.map((t) => (
              <option key={t.label} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={selectedSourceKind}
            onChange={(e) => {
              setPage(1);
              setSelectedSourceKind(e.target.value as MediaSourceKind | '');
            }}
            className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-sm focus:border-emerald-500 focus:outline-none"
          >
            {SOURCE_KINDS.map((s) => (
              <option key={s.label} value={s.value}>
                {s.label}
              </option>
            ))}
          </select></>}
        </div>

        {canManage && (
          <Button onClick={() => setShowUploadModal(true)}>
            + Upload Media Asset
          </Button>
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

      {loading ? (
        <div className="py-16 text-center text-sm text-stone-500">Loading media assets...</div>
      ) : mediaList.length === 0 ? (
        <div className="rounded-lg border border-dashed border-stone-300 py-16 text-center">
          <h3 className="text-base font-semibold text-stone-800">{recentIds!==undefined?'No recently opened assets':'No media assets found'}</h3>
          <p className="mt-1 text-sm text-stone-500">
            {recentIds!==undefined?'Open an asset from a folder to see it here.':collection?`Upload a ${collection.mediaType==='DOCUMENT'?'PDF':'photo'} to see it here.`:'Upload images, videos, or audio files, or generate spoken voiceovers in Voiceover Studio.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {mediaList.map((item) => {
            const dur = formatDuration(item);
            const isTts = item.sourceKind === 'TTS_GENERATED';
            const canModify = Boolean(item.tenantId && tenantId && item.tenantId === tenantId);

            return (
              <div
                key={item.id}
                onClick={() => {onOpened?.(item.id);setPreviewMedia(item)}}
                className="group cursor-pointer overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
              >
                <div className="relative aspect-video w-full bg-stone-900 flex items-center justify-center overflow-hidden">
                  {item.mediaType === 'IMAGE' ? (
                    <img
                      src={item.url}
                      alt={item.title}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                    />
                  ) : item.mediaType === 'VIDEO' ? (
                    <div className="flex flex-col items-center gap-1 text-stone-300">
                      <span className="text-3xl">▶</span>
                      <span className="text-xs font-medium">Video</span>
                    </div>
                  ) : item.mediaType === 'AUDIO' ? (
                    <div className="flex flex-col items-center gap-1 text-stone-300">
                      <span className="text-3xl">{isTts ? '🎙' : '🎵'}</span>
                      <span className="text-xs font-medium">{isTts ? 'TTS Voiceover' : 'Audio Track'}</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-stone-300">
                      <span className="text-3xl">📄</span>
                      <span className="text-xs font-medium">Document</span>
                    </div>
                  )}

                  <div className="absolute top-2 left-2 flex gap-1">
                    <Badge variant="outline" className="bg-stone-900/80 text-white text-[11px] border-none">
                      {item.mediaType}
                    </Badge>
                    {isTts && (
                      <Badge variant="outline" className="bg-emerald-700/90 text-white text-[11px] border-none">
                        TTS
                      </Badge>
                    )}
                  </div>
                  {dur && (
                    <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                      {dur}
                    </span>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-semibold text-sm text-stone-900 line-clamp-1">{item.title}</h3>
                    <p className="text-xs text-stone-500 mt-1 line-clamp-2">
                      {item.description || item.fileName}
                    </p>
                  </div>

                  <div className="mt-3 pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400">
                    <span>{formatFileSize(item.fileSize)}</span>
                    {canManage && canModify && (
                      <div className="flex flex-wrap items-center gap-2">{libraryCategory&&<MediaItemFolderMenu itemId={item.id} title={item.title} folderId={item.folderId} category={libraryCategory} kind="media" token={token} tenantId={tenantId} onMoved={()=>void fetchMedia()}/>}
                        <button
                          type="button"
                          onClick={(e) => openEdit(item, e)}
                          className="text-stone-500 hover:text-emerald-700 font-medium"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={(e) => openReplace(item, e)}
                          className="text-stone-500 hover:text-emerald-700 font-medium"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleArchive(item.id, e)}
                          className="text-stone-400 hover:text-rose-600"
                        >
                          Archive
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-stone-200 pt-4 text-xs text-stone-500">
          <span>
            Page {page} of {totalPages} ({total} assets)
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewMedia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-4">
              <div>
                <div className="flex gap-2 mb-1">
                  <Badge variant="outline" className="text-xs">{previewMedia.mediaType}</Badge>
                  {previewMedia.sourceKind && (
                    <Badge variant="outline" className="text-xs">{previewMedia.sourceKind}</Badge>
                  )}
                </div>
                <h2 className="text-lg font-bold text-stone-900">{previewMedia.title}</h2>
              </div>
              <button type="button" onClick={() => setPreviewMedia(null)} className="text-stone-400 hover:text-stone-600">
                ✕
              </button>
            </div>

            <div className="overflow-hidden rounded-lg bg-stone-950 p-2 flex items-center justify-center">
              {previewMedia.mediaType === 'VIDEO' ? (
                <video controls preload="metadata" className="max-h-80 w-full rounded" src={previewMedia.url} />
              ) : previewMedia.mediaType === 'AUDIO' ? (
                <div className="w-full px-6 py-8">
                  <audio controls preload="metadata" className="w-full" src={previewMedia.url} />
                </div>
              ) : previewMedia.mediaType === 'IMAGE' ? (
                <img src={previewMedia.url} alt={previewMedia.title} className="max-h-96 w-auto object-contain rounded" />
              ) : (
                <button type="button" onClick={() => void openDocument(previewMedia)} className="p-8 text-sm text-emerald-400 underline">
                  Open PDF
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs text-stone-600 border-t pt-4">
              <div><strong className="text-stone-800">File:</strong> {previewMedia.fileName}</div>
              <div><strong className="text-stone-800">Size:</strong> {formatFileSize(previewMedia.fileSize)}</div>
              <div><strong className="text-stone-800">MIME:</strong> {previewMedia.mimeType}</div>
              <div><strong className="text-stone-800">Duration:</strong> {formatDuration(previewMedia) || '—'}</div>
            </div>

            {previewMedia.ttsConfig && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950 space-y-1">
                <div className="font-semibold">
                  TTS Metadata: {previewMedia.ttsConfig.language} · {previewMedia.ttsConfig.voiceId} ({previewMedia.ttsConfig.speed}x)
                </div>
                <p className="italic">“{previewMedia.ttsConfig.text}”</p>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t">
              <Button variant="outline" onClick={() => setPreviewMedia(null)}>Close Preview</Button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onPaste={handlePasteFromEvent}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b pb-4">
              <h2 className="text-lg font-bold text-stone-900">Upload Media Asset</h2>
              <button type="button" onClick={() => setShowUploadModal(false)} className="text-stone-400 hover:text-stone-600">✕</button>
            </div>

            <form onSubmit={handleUpload} className="mt-4 space-y-4">
              {collection?.mediaType !== 'DOCUMENT' && <div className="grid grid-cols-2 gap-2 rounded-lg bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => setUploadSource('file')}
                  className={`rounded-md py-1.5 text-xs font-semibold ${uploadSource === 'file' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'}`}
                >
                  Upload Local File (Multipart)
                </button>
                <button
                  type="button"
                  onClick={() => setUploadSource('url')}
                  className={`rounded-md py-1.5 text-xs font-semibold ${uploadSource === 'url' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'}`}
                >
                  External URL
                </button>
              </div>}

              <div>
                <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Asset Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Sun Salutation Demo Video"
                  className="w-full rounded border border-stone-300 p-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Media Type *</label>
                <select
                  value={mediaType}
                  disabled={!!collection}
                  onChange={(e) => setMediaType(e.target.value as MediaType)}
                  className="w-full rounded border border-stone-300 p-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  <option value="IMAGE">Image (Max 10 MB)</option>
                  <option value="VIDEO">Video (Max 150 MB)</option>
                  <option value="AUDIO">Audio (Max 50 MB)</option>
                  {collection?.mediaType === 'DOCUMENT' && <option value="DOCUMENT">PDF (Max 20 MB)</option>}
                </select>
              </div>

              {uploadSource === 'file' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Choose File or Paste from Clipboard *</label>
                    <input
                      type="file"
                      required={!selectedFile}
                      accept={
                        mediaType === 'IMAGE'
                          ? 'image/jpeg,image/png,image/webp,image/gif'
                          : mediaType === 'VIDEO'
                            ? 'video/mp4,video/webm,video/quicktime'
                            : mediaType === 'DOCUMENT'
                              ? 'application/pdf'
                              : 'audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/ogg,audio/webm'
                      }
                      onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
                      className="w-full rounded border border-stone-300 p-2 text-sm"
                    />
                  </div>
                  {mediaType !== 'DOCUMENT' && <div
                    tabIndex={0}
                    onPaste={handlePasteFromEvent}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/50 p-3 text-xs text-stone-700 focus:border-emerald-600 focus:outline-none"
                  >
                    <span>Copy any image &amp; press <kbd className="rounded border bg-white px-1.5 py-0.5 font-mono text-[11px]">Ctrl+V</kbd> here</span>
                    <button
                      type="button"
                      onClick={() => void handleClipboardReadClick()}
                      className="rounded-md border border-emerald-600 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                    >
                      Paste from Clipboard
                    </button>
                  </div>}
                  {pasteError && <p role="alert" className="text-xs text-rose-600">{pasteError}</p>}
                  {selectedFile && (
                    <div className="flex items-center gap-3 rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-xs">
                      {pastePreviewUrl && (
                        <img src={pastePreviewUrl} alt={selectedFile.name} className="h-12 w-12 shrink-0 rounded object-cover border border-stone-200 bg-white" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-stone-900">{selectedFile.name}</p>
                        <p className="text-stone-500">{formatFileSize(selectedFile.size)} · {selectedFile.type || 'file'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleFilePick(null)}
                        className="rounded border border-stone-300 bg-white px-2 py-1 text-[11px] font-medium text-stone-600 hover:bg-stone-100 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                  {uploading && (
                    <div className="mt-2 space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200">
                        <div className="h-full bg-emerald-600 transition-all" style={{ width: `${uploadProgress}%` }} />
                      </div>
                      <p className="text-xs text-stone-500">Uploading... {uploadProgress}%</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Media URL *</label>
                    <input
                      type="url"
                      required
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded border border-stone-300 p-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">File Name *</label>
                      <input
                        type="text"
                        required
                        value={fileName}
                        onChange={(e) => setFileName(e.target.value)}
                        className="w-full rounded border border-stone-300 p-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">MIME Type *</label>
                      <input
                        type="text"
                        required
                        value={mimeType}
                        onChange={(e) => setMimeType(e.target.value)}
                        className="w-full rounded border border-stone-300 p-2 text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded border border-stone-300 p-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t">
                <Button type="button" variant="outline" onClick={() => setShowUploadModal(false)}>Cancel</Button>
                <Button type="submit" disabled={uploading}>{uploading ? 'Uploading...' : 'Save Asset'}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingMedia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-lg font-bold text-stone-900">Edit Media Asset</h2>
              <button type="button" onClick={() => setEditingMedia(null)} className="text-stone-400 hover:text-stone-600">✕</button>
            </div>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded border border-stone-300 p-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-stone-600 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full rounded border border-stone-300 p-2 text-sm"
                />
              </div>
              {editingMedia.mediaType === 'IMAGE' && <label className="block text-xs font-semibold uppercase text-stone-600">Used for
                <select value={editPurpose} onChange={(e) => setEditPurpose(e.target.value as MediaPurpose)} className="mt-1 w-full rounded border border-stone-300 bg-white p-2 text-sm font-normal normal-case text-stone-900">
                  {(Object.keys(PURPOSES) as MediaPurpose[]).map((p) => <option key={p} value={p}>{PURPOSES[p]}</option>)}
                </select>
              </label>}
              <div className="flex justify-end gap-3 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setEditingMedia(null)}>Cancel</Button>
                <Button type="submit" disabled={savingEdit}>{savingEdit ? 'Saving...' : 'Save Changes'}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Replace File Modal */}
      {replacingMedia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-lg font-bold text-stone-900">Replace Media File</h2>
              <button type="button" onClick={() => setReplacingMedia(null)} className="text-stone-400 hover:text-stone-600">✕</button>
            </div>
            <form onSubmit={handleReplaceSubmit} className="mt-4 space-y-4">
              <p className="text-xs text-stone-600">
                Replacing file for <strong>{replacingMedia.title}</strong> ({replacingMedia.mediaType}). Assets referenced by published sequences cannot be replaced.
              </p>
              <input
                type="file"
                required
                accept={
                  replacingMedia.mediaType === 'IMAGE'
                    ? 'image/*'
                    : replacingMedia.mediaType === 'VIDEO'
                      ? 'video/*'
                      : replacingMedia.mediaType === 'DOCUMENT'
                        ? 'application/pdf'
                        : 'audio/*'
                }
                onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
                className="w-full rounded border border-stone-300 p-2 text-sm"
              />
              {replacingBusy && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-stone-200">
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${uploadProgress}%` }} />
                </div>
              )}
              <div className="flex justify-end gap-3 pt-3 border-t">
                <Button type="button" variant="outline" onClick={() => setReplacingMedia(null)}>Cancel</Button>
                <Button type="submit" disabled={replacingBusy || !replaceFile}>
                  {replacingBusy ? 'Replacing...' : 'Replace File'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
