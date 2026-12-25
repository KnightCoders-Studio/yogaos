'use client';
import { Toast } from '@yogaos/ui';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { downloadInvoicePdf } from '@yogaos/api-client';
import { useAuth } from '../context/auth-context';
import { secondaryStyle } from '../lib/institute-api';

/** Downloads the invoice PDF of one payment or shop order. */
export function DownloadInvoice({ path, number }: { path: string; number: string }) {
  const { token, activeTenantId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const download = async () => {
    if (!token || !activeTenantId) return;
    setBusy(true); setError('');
    try { await downloadInvoicePdf(path, token, number, activeTenantId); } catch (e) { setError(e instanceof Error ? e.message : 'The invoice could not be downloaded. Try again.'); } finally { setBusy(false); }
  };
  return <><button type="button" disabled={busy} aria-label={`Download invoice ${number}`} className={secondaryStyle} onClick={() => void download()}><Download size={15} aria-hidden /> {busy ? 'Preparing…' : 'Invoice'}</button>{error && <Toast variant="error" onClose={() => setError('')}>{error}</Toast>}</>;
}
