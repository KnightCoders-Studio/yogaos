'use client';

import { signInStorage } from '../../lib/owner-view';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChatsWorkspace } from '@yogaos/ui';

export default function AcademyChatsPage() {
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/v1';
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setStudentToken(signInStorage.getItem('yogaos_student_token'));
    setStaffToken(signInStorage.getItem('yogaos_academy_token'));
    setTenantId(signInStorage.getItem('yogaos_academy_tenant_id'));
    setChecked(true);
  }, []);

  if (!checked) {
    return <p className="p-6 text-sm text-stone-500">Loading chats…</p>;
  }

  const activeToken = studentToken || (staffToken && tenantId ? staffToken : null);
  const activeTenant = studentToken ? null : tenantId;

  if (!activeToken) {
    return (
      <div className="mx-auto mt-12 max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center dark:border-stone-800 dark:bg-stone-900">
        <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">Studio Chats</h1>
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">
          Please sign in to your Student account to chat with your studio owners and teachers.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-flex items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full py-2 max-lg:[--chat-height:calc(100dvh-170px)] max-lg:[--chat-min-height:320px]">
      <ChatsWorkspace
        apiBaseUrl={apiBaseUrl}
        token={activeToken}
        tenantId={activeTenant}
        title="Studio Chats"
      />
    </div>
  );
}
