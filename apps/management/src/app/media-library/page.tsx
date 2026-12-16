'use client';

import React, { useState } from 'react';
import { useAuth } from '../../context/auth-context';
import { Badge } from '@yogaos/ui';
import { MediaAssetsPanel } from '../../components/media-library/MediaAssetsPanel';
import { VoiceoverStudioPanel } from '../../components/media-library/VoiceoverStudioPanel';
import { ElementTemplatesPanel } from '../../components/media-library/ElementTemplatesPanel';
import { MediaFolderNavigator, type LibraryCategory } from '../../components/media-library/MediaFolderNavigator';

type LibrarySection = 'visuals' | 'voiceover' | 'elements' | 'supporting';

export default function MediaLibraryPage() {
  const { activeTenantId, activeRole, token } = useAuth();
  const [section, setSection] = useState<LibrarySection>('visuals');
  const [folderId,setFolderId]=useState<string|null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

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
        ].map((tab) => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={section === tab.key}
            type="button"
            onClick={() => setSection(tab.key)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              section === tab.key
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Section */}
      <MediaFolderNavigator key={section} category={({visuals:'VISUALS',voiceover:'VOICEOVERS',elements:'ELEMENTS',supporting:'SUPPORTING_AUDIO'} as Record<LibrarySection,LibraryCategory>)[section]} token={token} tenantId={activeTenantId??null} canManage={canManage} onFolderChange={setFolderId} onChanged={()=>setRefreshSignal(n=>n+1)}/>
      {section === 'visuals' && (
        <MediaAssetsPanel
          token={token}
          tenantId={activeTenantId ?? null}
          canManage={canManage}
          refreshSignal={refreshSignal}
          folderId={folderId}
          libraryCategory="VISUALS"
        />
      )}

      {section === 'voiceover' && (
        <><VoiceoverStudioPanel
          token={token}
          tenantId={activeTenantId ?? null}
          canManage={canManage}
          onSaved={() => setRefreshSignal((n) => n + 1)}
        /><MediaAssetsPanel token={token} tenantId={activeTenantId??null} canManage={canManage} refreshSignal={refreshSignal} folderId={folderId} libraryCategory="VOICEOVERS"/></>
      )}

      {section === 'elements' && (
        <ElementTemplatesPanel
          token={token}
          tenantId={activeTenantId ?? null}
          canManage={canManage}
          refreshSignal={refreshSignal}
          folderId={folderId}
        />
      )}
      {section === 'supporting' && <MediaAssetsPanel token={token} tenantId={activeTenantId??null} canManage={canManage} refreshSignal={refreshSignal} folderId={folderId} libraryCategory="SUPPORTING_AUDIO"/>}
    </div>
  );
}
