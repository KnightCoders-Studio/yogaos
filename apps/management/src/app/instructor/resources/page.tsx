'use client';

import React from 'react';
import Link from 'next/link';
import { BookOpen, Film, Layers, Play, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@yogaos/ui';

const RESOURCE_ITEMS = [
  {
    title: 'Assigned Sequences',
    description: 'View published sequences assigned to your classes and prepare live playback.',
    href: '/instructor/sequences',
    cta: 'Open Assigned Sequences',
    Icon: Play,
  },
  {
    title: 'Sequence Studio',
    description: 'Create, organize, and edit timeline sequences in Studio V3.',
    href: '/sequences-v2',
    cta: 'Open Sequence Studio',
    Icon: Layers,
  },
  {
    title: 'Asana Library',
    description: 'Browse reusable asana poses, cues, and practice activities.',
    href: '/asana-library',
    cta: 'Open Asana Library',
    Icon: BookOpen,
  },
  {
    title: 'Media Library',
    description: 'Manage audio cues, visual assets, and class media files.',
    href: '/media-library',
    cta: 'Open Media Library',
    Icon: Film,
  },
] as const;

export default function InstructorResourcesPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 py-4 animate-fade-in">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          Teaching Resources
        </p>
        <h1 className="text-2xl font-serif font-bold tracking-tight text-stone-900 dark:text-stone-100">
          Sequences, Asanas &amp; Media
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Quick access to your assigned sequences, Sequence Studio, Asana Library, and Media Library.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {RESOURCE_ITEMS.map(({ title, description, href, cta, Icon }) => (
          <Card
            key={href}
            className="flex flex-col justify-between transition-all hover:border-emerald-300 hover:shadow-md dark:hover:border-emerald-700"
          >
            <CardHeader className="pb-2">
              <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <CardTitle className="text-lg">{title}</CardTitle>
              <CardDescription className="text-xs leading-relaxed">
                {description}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <Link
                href={href}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <span>{cta}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
