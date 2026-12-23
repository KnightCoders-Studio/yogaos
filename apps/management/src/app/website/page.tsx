'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Smartphone,
  Trash2,
  UploadCloud,
  ExternalLink,
  Navigation,
  X,
} from 'lucide-react';
import { getApiClient } from '@yogaos/api-client';
import {
  WEBSITE_FONT_PRESETS,
  WEBSITE_SECTION_TYPES,
  type OwnerStudioWebsiteState,
  type PublicStudioWebsitePayload,
  type StudioWebsiteConfig,
  type WebsiteListItem,
  type WebsitePage,
  type WebsiteSection,
  type WebsiteSectionType,
} from '@yogaos/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, StudioWebsiteRenderer } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';
import { LivePreview, WebsiteHomeEditor } from '../../components/website-home-editor';

type BuilderTab = 'home' | 'brand' | 'pages' | 'navigation' | 'seo' | 'preview';

const SECTION_LABELS: Record<WebsiteSectionType, string> = {
  HERO: 'Hero Banner',
  ABOUT: 'About Studio',
  CLASSES: 'Classes / Batches (Live V2)',
  TEACHERS: 'Teachers (Live Profiles)',
  BENEFITS: 'Benefits Grid',
  GALLERY: 'Image Gallery',
  TESTIMONIALS: 'Testimonials',
  FAQ: 'FAQ Accordion',
  CONTACT: 'Contact & Inquiry Form',
  CTA: 'Call to Action',
};

const ITEMS_SUPPORTED: WebsiteSectionType[] = ['BENEFITS', 'GALLERY', 'TESTIMONIALS', 'FAQ'];

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function createSection(type: WebsiteSectionType, order: number, slug: string): WebsiteSection {
  const base = `/site/${slug}`;
  return {
    id: uid('sec'),
    type,
    visible: true,
    order,
    eyebrow: '',
    heading: SECTION_LABELS[type],
    subheading: '',
    body: '',
    imageUrl: '',
    ctaLabel: type === 'HERO' ? 'Explore Classes' : type === 'CTA' ? 'Send an Inquiry' : '',
    ctaHref: type === 'HERO' ? `${base}/classes` : type === 'CTA' ? `${base}/contact` : '',
    secondaryCtaLabel: '',
    secondaryCtaHref: '',
    items:
      type === 'FAQ'
        ? [{ id: uid('item'), title: 'Do I need prior yoga experience?', description: 'No — all levels are welcome.', author: '', role: '', imageUrl: '' }]
        : type === 'TESTIMONIALS'
        ? [{ id: uid('item'), title: '', description: 'A calm, welcoming space with knowledgeable teachers.', author: 'Studio Student', role: 'Regular Member', imageUrl: '' }]
        : type === 'BENEFITS'
        ? [{ id: uid('item'), title: 'Mindful Guidance', description: 'Personal cues and safe progression in every class.', author: '', role: '', imageUrl: '' }]
        : [],
  };
}

export default function WebsiteManagerPage() {
  const { activeRole, activeTenantId, token, isLoading } = useAuth();
  const [state, setState] = useState<OwnerStudioWebsiteState | null>(null);
  const [draft, setDraft] = useState<StudioWebsiteConfig | null>(null);
  const [previewPayload, setPreviewPayload] = useState<PublicStudioWebsitePayload | null>(null);
  const [tab, setTab] = useState<BuilderTab>('home');
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewPageSlug, setPreviewPageSlug] = useState<string>('home');
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageSlug, setNewPageSlug] = useState('');
  const [addSectionType, setAddSectionType] = useState<WebsiteSectionType>('HERO');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Media Picker modal state
  const [mediaTarget, setMediaTarget] = useState<((url: string) => void) | null>(null);
  const [mediaItems, setMediaItems] = useState<Array<{ id: string; title: string; url: string }>>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mediaError, setMediaError] = useState('');

  const isOwner = activeRole === 'OWNER';

  const academyBaseUrl =
    typeof process !== 'undefined' && process.env.NEXT_PUBLIC_ACADEMY_URL
      ? process.env.NEXT_PUBLIC_ACADEMY_URL.replace(/\/$/, '')
      : 'http://localhost:3000';

  const loadState = useCallback(async () => {
    if (!token || !activeTenantId || !isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const [ownerState, preview] = await Promise.all([
        client.getOwnerWebsiteState(),
        client.getOwnerWebsitePreview().catch(() => null),
      ]);
      setState(ownerState);
      setDraft(ownerState.draftConfig);
      setPreviewPayload(preview);
      setSelectedPageId((prev) =>
        ownerState.draftConfig.pages.some((p) => p.id === prev)
          ? prev
          : ownerState.draftConfig.pages.find((p) => p.slug !== 'home')?.id ?? ''
      );
      setDirty(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to load website builder.');
    } finally {
      setLoading(false);
    }
  }, [token, activeTenantId, isOwner]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const updateDraft = (updater: (prev: StudioWebsiteConfig) => StudioWebsiteConfig) => {
    setDraft((prev) => {
      if (!prev) return prev;
      setDirty(true);
      setStatusMessage(null);
      return updater(prev);
    });
  };

  const openMediaPicker = async (onSelect: (url: string) => void) => {
    if (!token || !activeTenantId) return;
    setMediaTarget(() => onSelect);
    setMediaError('');
    setMediaLoading(true);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const res = await client.getMediaAssets({ mediaType: 'IMAGE', limit: 40 });
      const rows = Array.isArray(res?.assets)
        ? res.assets
        : Array.isArray(res?.items)
        ? res.items
        : Array.isArray(res)
        ? res
        : [];
      setMediaItems(
        rows
          .filter((r: any) => Boolean(r?.url))
          .map((r: any) => ({
            id: r.id,
            title: r.title || r.fileName || 'Studio Image',
            url: r.url,
          }))
      );
    } catch {
      setMediaItems([]);
    } finally {
      setMediaLoading(false);
    }
  };

  /** Uploads a photo from the computer, keeps it in the Media Library and uses it right away. */
  const uploadPhoto = async (file: File) => {
    if (!token || !activeTenantId || !mediaTarget) return;
    setUploading(true);
    setMediaError('');
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const up = await client.uploadMediaFileMultipart({ file, mediaType: 'IMAGE' });
      await client.createMediaAsset({
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Website photo',
        mediaType: 'IMAGE',
        fileName: up.fileName,
        fileSize: up.fileSize,
        mimeType: up.mimeType,
        storageKey: up.storageKey,
        url: up.url,
        sha256Hash: up.sha256Hash,
      } as Parameters<typeof client.createMediaAsset>[0]);
      mediaTarget(up.url);
      setMediaTarget(null);
    } catch (err: any) {
      setMediaError(err?.message || 'The photo could not be uploaded.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft || !token || !activeTenantId) return;
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const next = await client.saveWebsiteDraft(draft);
      setState(next);
      setDraft(next.draftConfig);
      const preview = await client.getOwnerWebsitePreview().catch(() => null);
      if (preview) setPreviewPayload(preview);
      setDirty(false);
      setStatusMessage('Draft saved. Your live published website has not been changed.');
    } catch (err: any) {
      setError(err?.message || 'Failed to save draft.');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!draft || !token || !activeTenantId) return;
    setPublishing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      if (dirty) {
        await client.saveWebsiteDraft(draft);
      }
      const next = await client.publishWebsite();
      setState(next);
      setDraft(next.draftConfig);
      const preview = await client.getOwnerWebsitePreview().catch(() => null);
      if (preview) setPreviewPayload(preview);
      setDirty(false);
      setStatusMessage(`Website published as version v${next.version}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to publish website.');
    } finally {
      setPublishing(false);
    }
  };

  const handleRestoreDraft = async () => {
    if (!token || !activeTenantId || !state?.hasPublishedVersion) return;
    if (!window.confirm('Restore your draft from the currently published website? Unsaved draft edits will be replaced.')) {
      return;
    }
    setRestoring(true);
    setError(null);
    setStatusMessage(null);
    try {
      const client = getApiClient();
      client.setAuthToken(token);
      client.setTenantId(activeTenantId);
      const next = await client.restoreWebsiteDraft();
      setState(next);
      setDraft(next.draftConfig);
      const preview = await client.getOwnerWebsitePreview().catch(() => null);
      if (preview) setPreviewPayload(preview);
      setDirty(false);
      setStatusMessage(`Draft restored from live published version v${next.version}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to restore draft.');
    } finally {
      setRestoring(false);
    }
  };

  if (isLoading || loading) {
    return (
      <div className="py-16 text-center text-sm text-stone-500">
        Loading Website Builder…
      </div>
    );
  }

  if (!isOwner) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-5 w-5" />
            Owner Access Required
          </CardTitle>
          <CardDescription>
            Only the studio Owner can edit, preview drafts, or publish the public studio website.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (!state || !draft) {
    return (
      <Card className="mx-auto max-w-xl mt-10">
        <CardContent className="py-8 text-center space-y-3">
          <p className="text-sm text-rose-600">{error || 'Unable to load website configuration.'}</p>
          <Button variant="outline" size="sm" onClick={() => void loadState()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const activePage: WebsitePage | undefined =
    draft.pages.find((p) => p.id === selectedPageId && p.slug !== 'home') ?? draft.pages.find((p) => p.slug !== 'home');
  const homeUrl = `${academyBaseUrl}/website-preview`;
  const liveUrl = `${academyBaseUrl}${state.publicBasePath}`;
  const previewPage =
    draft.pages.find((p) => p.slug === previewPageSlug) ?? draft.pages[0];

  const updatePage = (pageId: string, updater: (p: WebsitePage) => WebsitePage) => {
    updateDraft((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => (p.id === pageId ? updater(p) : p)),
    }));
  };

  const handleAddPage = () => {
    const title = newPageTitle.trim();
    const slug = (newPageSlug.trim() || title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!title || !slug) return;
    if (draft.pages.some((p) => p.slug === slug)) {
      setError(`A page with slug "${slug}" already exists.`);
      return;
    }
    const id = uid('page');
    updateDraft((prev) => ({
      ...prev,
      pages: [
        ...prev.pages,
        {
          id,
          slug,
          title,
          description: '',
          seoTitle: `${title} — ${prev.branding.studioName}`,
          seoDescription: '',
          isSystem: false,
          visible: true,
          sections: [createSection('ABOUT', 0, state.studio.slug)],
        },
      ],
      navigation: [
        ...prev.navigation,
        {
          id: uid('nav'),
          label: title,
          href: `${state.publicBasePath}/${slug}`,
          visible: true,
          order: prev.navigation.length,
        },
      ],
    }));
    setSelectedPageId(id);
    setNewPageTitle('');
    setNewPageSlug('');
    setError(null);
  };

  const moveSection = (pageId: string, index: number, delta: -1 | 1) => {
    updatePage(pageId, (page) => {
      const target = index + delta;
      if (target < 0 || target >= page.sections.length) return page;
      const next = [...page.sections];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return {
        ...page,
        sections: next.map((s, i) => ({ ...s, order: i })),
      };
    });
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Top Action Header */}
      <div className="flex flex-col gap-4 border-b border-stone-200 pb-4 dark:border-stone-800 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Globe className="h-6 w-6 text-emerald-700" />
              Website Builder
            </h1>
            {state.hasPublishedVersion ? (
              <Badge variant="success">Live v{state.version}</Badge>
            ) : (
              <Badge variant="outline">Not Published Yet</Badge>
            )}
            {dirty && <Badge variant="default">Unsaved Changes</Badge>}
          </div>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            Change photos, texts, teachers, courses and colours. Visitors see your changes after you press Publish.
            {state.publishedAt ? ` Last published ${new Date(state.publishedAt).toLocaleString()}.` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadState()}
            disabled={loading || saving || publishing}
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            Reload
          </Button>
          {state.hasPublishedVersion && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRestoreDraft()}
              disabled={restoring || saving || publishing}
            >
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
              Restore Live
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleSaveDraft()}
            disabled={saving || publishing}
          >
            <Save className="h-3.5 w-3.5 mr-1.5" />
            {saving ? 'Saving…' : 'Save Draft'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setTab('preview')}
          >
            <Eye className="h-3.5 w-3.5 mr-1.5" />
            Preview
          </Button>
          <a
            href="/website/registrations"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
          >
            Registrations &amp; Payments
          </a>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handlePublish()}
            disabled={publishing || saving}
          >
            <UploadCloud className="h-3.5 w-3.5 mr-1.5" />
            {publishing ? 'Publishing…' : 'Publish'}
          </Button>
          {state.hasPublishedVersion && (
            <a
              href={liveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
            >
              Open Live
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Feedback */}
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </div>
      )}
      {statusMessage && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          {statusMessage}
        </div>
      )}

      {/* Builder Tabs */}
      <nav aria-label="Website Builder sections" className="flex gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-white p-1.5 text-xs font-medium dark:border-stone-800 dark:bg-stone-950 sm:text-sm">
        {(
          [
            ['home', 'Home page', LayoutTemplate],
            ['brand', 'Logo & contact', Palette],
            ['seo', 'Google & sharing', Search],
            ['pages', 'Extra pages', Layers],
            ['navigation', 'Extra pages menu', Navigation],
            ['preview', 'Preview', Eye],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 transition-colors ${
              tab === id
                ? 'bg-emerald-700 text-white'
                : 'text-stone-700 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      {tab === 'home' && draft.landing && (
        <WebsiteHomeEditor config={{ ...draft, landing: draft.landing }} data={previewPayload} previewUrl={homeUrl} pickImage={(onSelect) => void openMediaPicker(onSelect)} onChange={(landing) => updateDraft((p) => ({ ...p, landing }))} />
      )}

      {/* TAB: BRAND & THEME */}
      {tab === 'brand' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Studio Identity & Branding</CardTitle>
              <CardDescription className="text-xs">Name, tagline, logo, and favicon displayed across your public site.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="block text-xs font-medium">Studio Name</label>
                <input
                  type="text"
                  value={draft.branding.studioName}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, branding: { ...p.branding, studioName: e.target.value } }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Tagline</label>
                <input
                  type="text"
                  value={draft.branding.tagline}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, branding: { ...p.branding, tagline: e.target.value } }))
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Studio Logo</label>
                {draft.branding.logoUrl && (
                  <div className="mt-1.5 flex items-center gap-3 rounded-lg border border-stone-200 bg-stone-50 p-2 dark:border-stone-700 dark:bg-stone-900">
                    <img
                      src={draft.branding.logoUrl}
                      alt="Studio logo preview"
                      className="h-10 w-10 rounded-lg object-cover border border-stone-200 bg-white"
                    />
                    <span className="flex-1 truncate text-xs text-stone-500">
                      {draft.branding.logoUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({ ...p, branding: { ...p.branding, logoUrl: '' } }))
                      }
                      className="text-xs font-medium text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Paste image URL, upload a file, or pick from Library"
                    value={draft.branding.logoUrl}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, branding: { ...p.branding, logoUrl: e.target.value } }))
                    }
                    className="flex-1 min-w-[180px] rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  />
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100">
                    Upload Logo
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !token || !activeTenantId) return;
                        try {
                          setError(null);
                          setStatusMessage('Uploading logo…');
                          const client = getApiClient();
                          client.setAuthToken(token);
                          client.setTenantId(activeTenantId);
                          const uploaded = await client.uploadMediaFileMultipart({
                            file,
                            mediaType: 'IMAGE',
                          });
                          updateDraft((p) => ({
                            ...p,
                            branding: { ...p.branding, logoUrl: uploaded.url },
                          }));
                          setStatusMessage('Logo uploaded! Click Save Draft / Publish to apply.');
                        } catch (err: any) {
                          setError(err?.message || 'Failed to upload logo.');
                          setStatusMessage(null);
                        }
                      }}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void openMediaPicker((url) =>
                        updateDraft((p) => ({ ...p, branding: { ...p.branding, logoUrl: url } }))
                      )
                    }
                  >
                    <ImageIcon className="h-3.5 w-3.5 mr-1" />
                    Library
                  </Button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Favicon URL</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    placeholder="https://..."
                    value={draft.branding.faviconUrl}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, branding: { ...p.branding, faviconUrl: e.target.value } }))
                    }
                    className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void openMediaPicker((url) =>
                        updateDraft((p) => ({ ...p, branding: { ...p.branding, faviconUrl: url } }))
                      )
                    }
                  >
                    <ImageIcon className="h-3.5 w-3.5 mr-1" />
                    Library
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Colors & Typography</CardTitle>
              <CardDescription className="text-xs">Only for the extra pages. The home page colour is under Home page.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    ['primaryColor', 'Primary Color'],
                    ['accentColor', 'Hero / Accent'],
                    ['backgroundColor', 'Background'],
                    ['textColor', 'Text Color'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-xs font-medium">{label}</label>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        type="color"
                        value={draft.branding[key]}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, branding: { ...p.branding, [key]: e.target.value } }))
                        }
                        className="h-9 w-10 cursor-pointer rounded border border-stone-300"
                      />
                      <input
                        type="text"
                        value={draft.branding[key]}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, branding: { ...p.branding, [key]: e.target.value } }))
                        }
                        className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-stone-700 dark:bg-stone-900"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium">Heading Font</label>
                  <select
                    value={draft.branding.headingFont}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        branding: { ...p.branding, headingFont: e.target.value as any },
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  >
                    {WEBSITE_FONT_PRESETS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Body Font</label>
                  <select
                    value={draft.branding.bodyFont}
                    onChange={(e) =>
                      updateDraft((p) => ({
                        ...p,
                        branding: { ...p.branding, bodyFont: e.target.value as any },
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  >
                    {WEBSITE_FONT_PRESETS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Contact Details</CardTitle>
              <CardDescription className="text-xs">Shown on your website. Empty fields use your branch details.</CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  ['phone', 'Phone'],
                  ['whatsapp', 'WhatsApp'],
                  ['email', 'Email'],
                  ['hours', 'Studio Hours'],
                  ['address', 'Address'],
                  ['mapUrl', 'Google Maps URL'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className={key === 'address' ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs font-medium">{label}</label>
                  <input
                    type="text"
                    value={draft.contact[key]}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, contact: { ...p.contact, [key]: e.target.value } }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  />
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Social Links</CardTitle>
              <CardDescription className="text-xs">Shown in your public website footer.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(
                [
                  ['instagram', 'Instagram URL'],
                  ['facebook', 'Facebook URL'],
                  ['youtube', 'YouTube URL'],
                  ['linkedin', 'LinkedIn URL'],
                  ['website', 'External Website URL'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="block text-xs font-medium">{label}</label>
                  <input
                    type="text"
                    placeholder="https://..."
                    value={draft.social[key]}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, social: { ...p.social, [key]: e.target.value } }))
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                  />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB: PAGES & SECTIONS */}
      {tab === 'pages' && activePage && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <aside className="space-y-4 lg:col-span-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Pages</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {draft.pages.filter((p) => p.slug !== 'home').map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPageId(p.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                      p.id === activePage.id
                        ? 'bg-emerald-700 text-white'
                        : 'hover:bg-stone-100 dark:hover:bg-stone-800'
                    }`}
                  >
                    <span className="truncate">{p.title}</span>
                    <span className="text-[10px] opacity-80">/{p.slug}</span>
                  </button>
                ))}
                <div className="space-y-2 border-t border-stone-200 pt-3 dark:border-stone-800">
                  <input
                    type="text"
                    placeholder="New page title"
                    value={newPageTitle}
                    onChange={(e) => setNewPageTitle(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                  />
                  <input
                    type="text"
                    placeholder="Slug (optional, e.g. workshops)"
                    value={newPageSlug}
                    onChange={(e) => setNewPageSlug(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                  />
                  <Button type="button" variant="outline" size="sm" className="w-full" onClick={handleAddPage}>
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Add Page
                  </Button>
                </div>
              </CardContent>
            </Card>
          </aside>

          <div className="space-y-4 lg:col-span-9">
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="text-lg">Editing: {activePage.title}</CardTitle>
                  <CardDescription className="text-xs">
                    Path: {state.publicBasePath}{activePage.slug === 'home' ? '' : `/${activePage.slug}`}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updatePage(activePage.id, (p) => ({ ...p, visible: !p.visible }))
                    }
                  >
                    {activePage.visible ? <Eye className="h-3.5 w-3.5 mr-1" /> : <EyeOff className="h-3.5 w-3.5 mr-1" />}
                    {activePage.visible ? 'Visible' : 'Hidden'}
                  </Button>
                  {!activePage.isSystem && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        updateDraft((prev) => {
                          const remaining = prev.pages.filter((p) => p.id !== activePage.id);
                          setSelectedPageId(remaining[0]?.id ?? '');
                          return {
                            ...prev,
                            pages: remaining,
                            navigation: prev.navigation.filter(
                              (n) => n.href !== `${state.publicBasePath}/${activePage.slug}`
                            ),
                          };
                        });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1 text-rose-600" />
                      Delete Page
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3 dark:border-stone-800 dark:bg-stone-900">
                  <select
                    value={addSectionType}
                    onChange={(e) => setAddSectionType(e.target.value as WebsiteSectionType)}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-950"
                  >
                    {WEBSITE_SECTION_TYPES.map((t) => (
                      <option key={t} value={t}>{SECTION_LABELS[t]}</option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      updatePage(activePage.id, (p) => ({
                        ...p,
                        sections: [
                          ...p.sections,
                          createSection(addSectionType, p.sections.length, state.studio.slug),
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Add Section
                  </Button>
                </div>

                {activePage.sections.length === 0 ? (
                  <p className="py-8 text-center text-xs text-stone-500">
                    No sections yet. Add a structured section above.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {activePage.sections.map((section, idx) => {
                      const updateSection = (patch: Partial<WebsiteSection>) => {
                        updatePage(activePage.id, (p) => ({
                          ...p,
                          sections: p.sections.map((s) =>
                            s.id === section.id ? { ...s, ...patch } : s
                          ),
                        }));
                      };
                      const updateItem = (itemId: string, patch: Partial<WebsiteListItem>) => {
                        updateSection({
                          items: section.items.map((it) =>
                            it.id === itemId ? { ...it, ...patch } : it
                          ),
                        });
                      };
                      return (
                        <div
                          key={section.id}
                          className="rounded-xl border border-stone-200 bg-white p-4 space-y-3 dark:border-stone-800 dark:bg-stone-950"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2 dark:border-stone-800">
                            <div className="flex items-center gap-2">
                              <Badge variant={section.visible ? 'success' : 'outline'}>
                                {SECTION_LABELS[section.type]}
                              </Badge>
                              {!section.visible && <span className="text-[11px] text-stone-400">Hidden</span>}
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2"
                                disabled={idx === 0}
                                onClick={() => moveSection(activePage.id, idx, -1)}
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2"
                                disabled={idx === activePage.sections.length - 1}
                                onClick={() => moveSection(activePage.id, idx, 1)}
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2"
                                onClick={() => updateSection({ visible: !section.visible })}
                              >
                                {section.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-rose-600"
                                onClick={() =>
                                  updatePage(activePage.id, (p) => ({
                                    ...p,
                                    sections: p.sections.filter((s) => s.id !== section.id),
                                  }))
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-medium text-stone-500">Eyebrow</label>
                              <input
                                type="text"
                                value={section.eyebrow}
                                onChange={(e) => updateSection({ eyebrow: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-stone-500">Heading</label>
                              <input
                                type="text"
                                value={section.heading}
                                onChange={(e) => updateSection({ heading: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-medium text-stone-500">Subheading</label>
                              <input
                                type="text"
                                value={section.subheading}
                                onChange={(e) => updateSection({ subheading: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                              />
                            </div>
                            {(section.type === 'HERO' || section.type === 'ABOUT') && (
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-medium text-stone-500">Body Text</label>
                                <textarea
                                  rows={3}
                                  value={section.body}
                                  onChange={(e) => updateSection({ body: e.target.value })}
                                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                                />
                              </div>
                            )}
                            {(section.type === 'HERO' || section.type === 'ABOUT') && (
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-medium text-stone-500">Image URL</label>
                                <div className="mt-1 flex gap-2">
                                  <input
                                    type="text"
                                    value={section.imageUrl}
                                    onChange={(e) => updateSection({ imageUrl: e.target.value })}
                                    className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                                  />
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      void openMediaPicker((url) => updateSection({ imageUrl: url }))
                                    }
                                  >
                                    <ImageIcon className="h-3.5 w-3.5 mr-1" />
                                    Library
                                  </Button>
                                </div>
                              </div>
                            )}
                            {(['HERO', 'ABOUT', 'CLASSES', 'TEACHERS', 'CTA'] as WebsiteSectionType[]).includes(section.type) && (
                              <>
                                <div>
                                  <label className="block text-[11px] font-medium text-stone-500">Primary Button Label</label>
                                  <input
                                    type="text"
                                    value={section.ctaLabel}
                                    onChange={(e) => updateSection({ ctaLabel: e.target.value })}
                                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-stone-500">Primary Button Link</label>
                                  <input
                                    type="text"
                                    value={section.ctaHref}
                                    onChange={(e) => updateSection({ ctaHref: e.target.value })}
                                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                                  />
                                </div>
                              </>
                            )}
                          </div>

                          {ITEMS_SUPPORTED.includes(section.type) && (
                            <div className="space-y-2 border-t border-stone-100 pt-3 dark:border-stone-800">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold">Items ({section.items.length})</span>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs"
                                  onClick={() =>
                                    updateSection({
                                      items: [
                                        ...section.items,
                                        { id: uid('item'), title: '', description: '', author: '', role: '', imageUrl: '' },
                                      ],
                                    })
                                  }
                                >
                                  <Plus className="h-3 w-3 mr-1" />
                                  Add Item
                                </Button>
                              </div>
                              {section.items.map((item) => (
                                <div key={item.id} className="grid grid-cols-1 gap-2 rounded-lg border border-stone-200 p-2.5 sm:grid-cols-2 dark:border-stone-800">
                                  <input
                                    type="text"
                                    placeholder={section.type === 'FAQ' ? 'Question' : 'Title / Caption'}
                                    value={item.title}
                                    onChange={(e) => updateItem(item.id, { title: e.target.value })}
                                    className="rounded border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
                                  />
                                  <input
                                    type="text"
                                    placeholder={section.type === 'FAQ' ? 'Answer' : section.type === 'TESTIMONIALS' ? 'Quote' : 'Description'}
                                    value={item.description}
                                    onChange={(e) => updateItem(item.id, { description: e.target.value })}
                                    className="rounded border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
                                  />
                                  {section.type === 'TESTIMONIALS' && (
                                    <>
                                      <input
                                        type="text"
                                        placeholder="Author name"
                                        value={item.author}
                                        onChange={(e) => updateItem(item.id, { author: e.target.value })}
                                        className="rounded border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
                                      />
                                      <input
                                        type="text"
                                        placeholder="Role / Member type"
                                        value={item.role}
                                        onChange={(e) => updateItem(item.id, { role: e.target.value })}
                                        className="rounded border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
                                      />
                                    </>
                                  )}
                                  {(section.type === 'GALLERY' || section.type === 'BENEFITS') && (
                                    <div className="flex gap-2 sm:col-span-2">
                                      <input
                                        type="text"
                                        placeholder="Image URL"
                                        value={item.imageUrl}
                                        onChange={(e) => updateItem(item.id, { imageUrl: e.target.value })}
                                        className="flex-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-900"
                                      />
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-7 text-xs"
                                        onClick={() =>
                                          void openMediaPicker((url) => updateItem(item.id, { imageUrl: url }))
                                        }
                                      >
                                        Library
                                      </Button>
                                    </div>
                                  )}
                                  <div className="sm:col-span-2 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateSection({
                                          items: section.items.filter((x) => x.id !== item.id),
                                        })
                                      }
                                      className="text-[11px] font-medium text-rose-600 hover:underline"
                                    >
                                      Remove item
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB: NAVIGATION */}
      {tab === 'navigation' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-lg">Header Navigation</CardTitle>
              <CardDescription className="text-xs">Control links displayed in your studio website header.</CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                updateDraft((p) => ({
                  ...p,
                  navigation: [
                    ...p.navigation,
                    { id: uid('nav'), label: 'New Link', href: state.publicBasePath, visible: true, order: p.navigation.length },
                  ],
                }))
              }
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Link
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {draft.navigation.map((item, idx) => (
              <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
                <input
                  type="text"
                  value={item.label}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      navigation: p.navigation.map((n) => (n.id === item.id ? { ...n, label: e.target.value } : n)),
                    }))
                  }
                  className="w-40 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                />
                <input
                  type="text"
                  value={item.href}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      navigation: p.navigation.map((n) => (n.id === item.id ? { ...n, href: e.target.value } : n)),
                    }))
                  }
                  className="flex-1 min-w-[180px] rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-stone-700 dark:bg-stone-900"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2"
                  disabled={idx === 0}
                  onClick={() =>
                    updateDraft((p) => {
                      const next = [...p.navigation];
                      const [m] = next.splice(idx, 1);
                      next.splice(idx - 1, 0, m);
                      return { ...p, navigation: next.map((x, i) => ({ ...x, order: i })) };
                    })
                  }
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2"
                  disabled={idx === draft.navigation.length - 1}
                  onClick={() =>
                    updateDraft((p) => {
                      const next = [...p.navigation];
                      const [m] = next.splice(idx, 1);
                      next.splice(idx + 1, 0, m);
                      return { ...p, navigation: next.map((x, i) => ({ ...x, order: i })) };
                    })
                  }
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2"
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      navigation: p.navigation.map((n) => (n.id === item.id ? { ...n, visible: !n.visible } : n)),
                    }))
                  }
                >
                  {item.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 px-2 text-rose-600"
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      navigation: p.navigation.filter((n) => n.id !== item.id),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* TAB: SEO */}
      {tab === 'seo' && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-lg">SEO & Social Preview Metadata</CardTitle>
            <CardDescription className="text-xs">Default title, meta description, and Open Graph image for search engines and social sharing.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-xs font-medium">SEO Title</label>
              <input
                type="text"
                value={draft.seo.title}
                onChange={(e) => updateDraft((p) => ({ ...p, seo: { ...p.seo, title: e.target.value } }))}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Meta Description</label>
              <textarea
                rows={3}
                value={draft.seo.description}
                onChange={(e) => updateDraft((p) => ({ ...p, seo: { ...p.seo, description: e.target.value } }))}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Social Preview (OG) Image URL</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={draft.seo.ogImageUrl}
                  onChange={(e) => updateDraft((p) => ({ ...p, seo: { ...p.seo, ogImageUrl: e.target.value } }))}
                  className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void openMediaPicker((url) =>
                      updateDraft((p) => ({ ...p, seo: { ...p.seo, ogImageUrl: url } }))
                    )
                  }
                >
                  <ImageIcon className="h-3.5 w-3.5 mr-1" />
                  Library
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB: DRAFT PREVIEW */}
      {tab === 'preview' && previewPage && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-950">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold">Preview Page:</span>
              <select
                value={previewPage.slug}
                onChange={(e) => setPreviewPageSlug(e.target.value)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
              >
                {draft.pages.map((p) => (
                  <option key={p.id} value={p.slug}>{p.title} (/{p.slug})</option>
                ))}
              </select>
            </div>
            {previewPage.slug !== 'home' && <div className="flex items-center gap-1">
              <Button
                type="button"
                variant={previewDevice === 'desktop' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setPreviewDevice('desktop')}
              >
                <Monitor className="h-3.5 w-3.5 mr-1" />
                Desktop
              </Button>
              <Button
                type="button"
                variant={previewDevice === 'mobile' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setPreviewDevice('mobile')}
              >
                <Smartphone className="h-3.5 w-3.5 mr-1" />
                Mobile
              </Button>
            </div>}
          </div>

          {previewPage.slug === 'home' ? <LivePreview config={draft} data={previewPayload} url={homeUrl} /> : (
          <div
            className={`mx-auto overflow-hidden rounded-2xl border border-stone-300/90 shadow-xl transition-all duration-300 ease-out dark:border-stone-700 ${
              previewDevice === 'mobile' ? 'max-w-[390px]' : 'w-full'
            }`}
          >
            <StudioWebsiteRenderer
              slug={state.studio.slug}
              config={draft}
              page={previewPage}
              batches={previewPayload?.batches ?? []}
              teachers={previewPayload?.teachers ?? []}
              branches={previewPayload?.branches ?? []}
              isPreview
              previewMode={previewDevice}
              onNavigate={(href) => {
                const base = state.publicBasePath;
                if (href === base || href === `${base}/`) {
                  setPreviewPageSlug('home');
                  return;
                }
                if (href.startsWith(`${base}/`)) {
                  const nextSlug = href.slice(base.length + 1).split('/')[0];
                  if (draft.pages.some((p) => p.slug === nextSlug)) {
                    setPreviewPageSlug(nextSlug);
                  }
                }
              }}
            />
          </div>
          )}
        </div>
      )}

      {/* MEDIA LIBRARY PICKER MODAL */}
      {mediaTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[80vh] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl space-y-4 dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Choose a photo</h2>
              <button type="button" onClick={() => setMediaTarget(null)} aria-label="Close media picker">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 p-5 text-center text-sm font-semibold text-emerald-900 focus-within:ring-2 focus-within:ring-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
              <UploadCloud className="h-6 w-6" aria-hidden />
              {uploading ? 'Uploading…' : 'Upload a photo from this device'}
              <span className="text-xs font-normal">JPG, PNG or WebP, up to 10 MB</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void uploadPhoto(file); }} />
            </label>
            {mediaError && <p role="alert" className="text-sm text-rose-700">{mediaError}</p>}
            {mediaLoading ? (
              <p className="py-10 text-center text-xs text-stone-500">Loading media library…</p>
            ) : mediaItems.length === 0 ? (
              <p className="py-10 text-center text-xs text-stone-500">
                Photos you upload will also appear here for next time.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {mediaItems.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      mediaTarget(m.url);
                      setMediaTarget(null);
                    }}
                    className="overflow-hidden rounded-xl border border-stone-200 text-left hover:border-emerald-600 dark:border-stone-700"
                  >
                    <img src={m.url} alt={m.title} className="h-28 w-full object-cover" />
                    <p className="truncate p-2 text-[11px] font-medium">{m.title}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
