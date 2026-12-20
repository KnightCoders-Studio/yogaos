'use client';

import { useParams } from 'next/navigation';
import { PublishedStudioPage } from '../../../../components/published-studio-page';

export default function DynamicStudioPage() {
  const { slug, pageSlug } = useParams<{ slug: string; pageSlug: string }>();
  return <PublishedStudioPage slug={slug} pageSlug={pageSlug} />;
}
