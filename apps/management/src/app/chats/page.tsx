'use client';

import React from 'react';
import { ChatsWorkspace } from '@yogaos/ui';
import { useAuth } from '../../context/auth-context';

export default function ManagementChatsPage() {
  const { token, activeTenantId, isLoading } = useAuth();
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1';

  if (isLoading) {
    return <p className="p-6 text-sm text-stone-500">Loading chats…</p>;
  }
  if (!token || !activeTenantId) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-stone-200 bg-white p-8 text-center dark:border-stone-800 dark:bg-stone-900">
        <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">Sign in required</h1>
        <p className="mt-2 text-sm text-stone-500">Sign in to your studio workspace to open Chats.</p>
      </div>
    );
  }

  return (
    <div className="w-full py-2">
      <ChatsWorkspace
        apiBaseUrl={apiBaseUrl}
        token={token}
        tenantId={activeTenantId}
        title="Chats"
      />
    </div>
  );
}
