'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/auth-context';
import {Clock3} from 'lucide-react';
import {parseRecentLibraryIds,recentLibraryKey,rememberLibraryId} from '../../lib/recent-library-items';
import { MediaAssetsPanel, type MediaCollection } from '../../components/media-library/MediaAssetsPanel';
import { VoiceoverStudioPanel } from '../../components/media-library/VoiceoverStudioPanel';
import { ElementTemplatesPanel } from '../../components/media-library/ElementTemplatesPanel';
import { MediaFolderNavigator, type LibraryCategory } from '../../components/media-library/MediaFolderNavigator';

/** Lists without folders. Product and website photos stay out of the teaching tabs, the syllabus and sequences. */
const COLLECTIONS = {
  documents: { purpose: 'TEACHING', mediaType: 'DOCUMENT' },
  products: { purpose: 'PRODUCT', mediaType: 'IMAGE' },
  website: { purpose: 'WEBSITE', mediaType: 'IMAGE' },
} satisfies Record<string, MediaCollection>;
type CollectionKey = keyof typeof COLLECTIONS;
type LibrarySection = 'visuals' | 'voiceover' | 'elements' | 'supporting';

export default function MediaLibraryPage() {
  const { user, activeTenantId, activeRole, token } = useAuth();
  const [section, setSection] = useState<LibrarySection>('visuals');
  const [collection, setCollection] = useState<CollectionKey | null>(null);
  const [folderId,setFolderId]=useState<string|null>(null);
  const [unfiled,setUnfiled]=useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const category=({visuals:'VISUALS',voiceover:'VOICEOVERS',elements:'ELEMENTS',supporting:'SUPPORTING_AUDIO'} as const)[section];
  const recentKey=user?.id&&activeTenantId?recentLibraryKey(user.id,activeTenantId,category):null;
  const [recent,setRecent]=useState<{key:string|null;ids:string[]}>({key:null,ids:[]});
  useEffect(()=>{try{setRecent({key:recentKey,ids:recentKey?parseRecentLibraryIds(localStorage.getItem(recentKey)):[]})}catch{setRecent({key:recentKey,ids:[]})}},[recentKey]);
  const opened=useCallback((id:string)=>{if(!recentKey)return;setRecent(previous=>{const ids=rememberLibraryId(previous.key===recentKey?previous.ids:[],id);try{localStorage.setItem(recentKey,JSON.stringify(ids))}catch{}return {key:recentKey,ids}})},[recentKey]);
  const recentIds=recent.key===recentKey?recent.ids:[];
  const canManage =
    activeRole === 'OWNER' ||
    activeRole === 'MANAGER' ||
    activeRole === 'INSTRUCTOR' ||
    activeRole === 'THERAPIST';

  if (!token) {
    return (
      <div className="container mx-auto max-w-7xl px-4 py-12 text-center text-sm text-stone-500">
        Sign in to access the Asset & Element Library.
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-stone-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            Asset & Element Library
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Manage studio images, videos, audio, pre-generated TTS voiceovers, and reusable class coordination elements.
          </p>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-3" role="tablist">
        {[
          { key: 'visuals' as const, label: 'Visuals' },
          { key: 'voiceover' as const, label: 'Audio / Voiceovers' },
          { key: 'elements' as const, label: 'Functional Elements' },
          { key: 'supporting' as const, label: 'Supporting Audio' },
          { key: 'documents' as const, label: 'PDFs' },
          { key: 'products' as const, label: 'Product photos' },
          { key: 'website' as const, label: 'Website photos' },
        ].map((tab) => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={(collection ?? section) === tab.key}
            type="button"
            onClick={() => {if((collection??section)===tab.key)return;if(tab.key in COLLECTIONS){setCollection(tab.key as CollectionKey);return}setCollection(null);setSection(tab.key as LibrarySection);setFolderId(null);setUnfiled(false)}}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              (collection ?? section) === tab.key
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Section */}
      {collection ? <MediaAssetsPanel key={collection} token={token} tenantId={activeTenantId ?? null} canManage={canManage} collection={COLLECTIONS[collection]} /> : <>
      <MediaFolderNavigator key={section+(activeTenantId??'')} category={({visuals:'VISUALS',voiceover:'VOICEOVERS',elements:'ELEMENTS',supporting:'SUPPORTING_AUDIO'} as Record<LibrarySection,LibraryCategory>)[section]} token={token} tenantId={activeTenantId??null} canManage={canManage} onFolderChange={id=>{setFolderId(id);setUnfiled(false)}} onUnfiled={()=>setUnfiled(true)} onChanged={()=>setRefreshSignal(n=>n+1)}/>
      {(folderId||unfiled)?<div key={section+(folderId??'unfiled')} className="space-y-6">
      {section === 'visuals' && (
        <MediaAssetsPanel
          token={token}
          tenantId={activeTenantId ?? null}
          canManage={canManage}
          refreshSignal={refreshSignal}
          folderId={folderId}
          onOpened={opened}
          libraryCategory="VISUALS"
        />
      )}

      {section === 'voiceover' && (
        <><VoiceoverStudioPanel
          token={token}
          tenantId={activeTenantId ?? null}
          canManage={canManage}
          folderId={folderId}
          onSaved={() => setRefreshSignal((n) => n + 1)}
        /><MediaAssetsPanel token={token} tenantId={activeTenantId??null} canManage={canManage} refreshSignal={refreshSignal} folderId={folderId} onOpened={opened} libraryCategory="VOICEOVERS"/></>
      )}

      {section === 'elements' && (
        <ElementTemplatesPanel
          token={token}
          tenantId={activeTenantId ?? null}
          canManage={canManage}
          refreshSignal={refreshSignal}
          folderId={folderId}
          onOpened={opened}
        />
      )}
      {section === 'supporting' && <MediaAssetsPanel token={token} tenantId={activeTenantId??null} canManage={canManage} refreshSignal={refreshSignal} folderId={folderId} onOpened={opened} libraryCategory="SUPPORTING_AUDIO"/>}
      </div>:<section key={recentKey??category} className="space-y-4"><div className="flex items-center gap-2"><Clock3 size={17} className="text-stone-400"/><h2 className="text-sm font-semibold text-stone-800">Recently Opened</h2><span className="ml-auto text-xs text-stone-400">Most recent first</span></div>{category==='ELEMENTS'?<ElementTemplatesPanel token={token} tenantId={activeTenantId??null} canManage={canManage} recentIds={recentIds} onOpened={opened}/>:<MediaAssetsPanel token={token} tenantId={activeTenantId??null} canManage={canManage} libraryCategory={category} recentIds={recentIds} onOpened={opened}/>}</section>}
      </>}
    </div>
  );
}
