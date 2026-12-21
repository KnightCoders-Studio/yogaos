'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getApiClient } from '@yogaos/api-client';
import type { PublicStudioWebsitePayload } from '@yogaos/contracts';
import { StudioWebsiteRenderer } from '@yogaos/ui';

export function PublishedStudioPage({
  slug,
  pageSlug,
}: {
  slug: string;
  pageSlug: string;
}) {
  const router = useRouter();
  const [payload, setPayload] = useState<PublicStudioWebsitePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getApiClient()
      .getPublicWebsite(slug)
      .then((data) => {
        if (!alive) return;
        setPayload(data);
        const page = data.config.pages.find((p) => p.slug === pageSlug);
        const seoTitle = page?.seoTitle || data.config.seo.title || data.config.branding.studioName;
        const seoDesc = page?.seoDescription || data.config.seo.description;
        if (typeof document !== 'undefined') {
          document.title = seoTitle;
          let meta = document.querySelector('meta[name="description"]');
          if (!meta && seoDesc) {
            meta = document.createElement('meta');
            meta.setAttribute('name', 'description');
            document.head.appendChild(meta);
          }
          if (meta && seoDesc) meta.setAttribute('content', seoDesc);
        }
      })
      .catch((err: any) => {
        if (!alive) return;
        setError(err?.message || 'Published website not found.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [slug, pageSlug]);

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-12 space-y-6">
        <div className="yoga-skeleton h-56 w-full rounded-3xl" />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <div className="yoga-skeleton h-40 rounded-2xl" />
          <div className="yoga-skeleton h-40 rounded-2xl" />
          <div className="yoga-skeleton h-40 rounded-2xl" />
        </div>
      </main>
    );
  }

  if (error || !payload) {
    return (
      <main className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <h1 className="font-serif text-2xl font-bold text-stone-900">Website Not Published</h1>
        <p className="text-sm text-stone-600">{error || 'This studio has not published this page yet.'}</p>
        <Link href={`/site/${slug}`} className="inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
          Back to Studio Home
        </Link>
      </main>
    );
  }

  const page = payload.config.pages.find((p) => p.slug === pageSlug);
  if (!page) {
    return (
      <main className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <h1 className="font-serif text-2xl font-bold text-stone-900">Page Not Found</h1>
        <p className="text-sm text-stone-600">The page &ldquo;{pageSlug}&rdquo; does not exist or is hidden.</p>
        <Link href={`/site/${slug}`} className="inline-block rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white">
          Back to {payload.config.branding.studioName}
        </Link>
      </main>
    );
  }

  return (
    <StudioWebsiteRenderer
      slug={slug}
      config={payload.config}
      page={page}
      batches={payload.batches}
      teachers={payload.teachers}
      branches={payload.branches}
      onNavigate={(href) => router.push(href)}
      onSubmitInquiry={async (body) => {
        const res = await getApiClient().submitPublicWebsiteInquiry(slug, body);
        return { message: res.message };
      }}
    />
  );
}
