'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toast } from './toast.js';

type ChatActorType = 'STAFF' | 'STUDENT';
type ChatRoomKind = 'DIRECT' | 'GROUP';
type ChatAttachmentKind = 'IMAGE' | 'AUDIO' | 'VIDEO' | 'DOCUMENT';

interface ChatAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: ChatAttachmentKind;
}

interface ChatPollOptionView {
  id: string;
  text: string;
  votes: Array<{ actorKey: string; actorName: string }>;
  voteCount: number;
  votedByMe: boolean;
}

interface ChatPollView {
  id: string;
  question: string;
  allowMultiple: boolean;
  totalVotes: number;
  options: ChatPollOptionView[];
}

interface ChatContact {
  actorType: ChatActorType;
  actorId: string;
  displayName: string;
  roleLabel: string;
  subtitle?: string | null;
}

interface ChatParticipantSummary {
  id: string;
  actorType: ChatActorType;
  actorId: string;
  displayName: string;
  roleLabel: string;
  isAdmin: boolean;
  lastReadAt: string;
  lastSeenAt: string | null;
  online: boolean;
}

interface ChatMessageItem {
  id: string;
  roomId: string;
  senderType: ChatActorType;
  senderId: string;
  senderName: string;
  kind: 'TEXT' | 'VOICE' | 'POLL' | 'STICKER';
  body: string;
  attachments: ChatAttachmentMeta[];
  mentions: string[];
  stickerId: string | null;
  poll: ChatPollView | null;
  replyToId: string | null;
  replyTo: { id: string; senderName: string; body: string; deleted: boolean } | null;
  reactions: Record<string, string[]>;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  isMine: boolean;
}

interface ChatRoomSummary {
  id: string;
  kind: ChatRoomKind;
  batchId: string | null;
  name: string;
  description: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessage: { id: string; senderName: string; body: string; deleted: boolean; createdAt: string } | null;
  participants: ChatParticipantSummary[];
  peer: ChatParticipantSummary | null;
}

interface ScheduledChatMessageItem {
  id: string;
  roomId: string;
  senderName: string;
  body: string;
  scheduledFor: string;
  status: string;
  createdAt: string;
}

interface ChatStickerItem {
  id: string;
  name: string;
  emoji: string;
  builtin?: boolean;
}

interface ChatMeIdentity {
  actorType: ChatActorType;
  actorId: string;
  actorKey: string;
  displayName: string;
  roleLabel: string;
}

function Svg({ className = 'h-4 w-4', children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {children}
    </svg>
  );
}
const ArrowLeft = ({ className }: { className?: string }) => <Svg className={className}><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></Svg>;
const BarChart2 = ({ className }: { className?: string }) => <Svg className={className}><line x1="18" x2="18" y1="20" y2="10"/><line x1="12" x2="12" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="14"/></Svg>;
const Bell = ({ className }: { className?: string }) => <Svg className={className}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></Svg>;
const Check = ({ className }: { className?: string }) => <Svg className={className}><path d="M20 6 9 17l-5-5"/></Svg>;
const CheckCheck = ({ className }: { className?: string }) => <Svg className={className}><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></Svg>;
const Clock = ({ className }: { className?: string }) => <Svg className={className}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></Svg>;
const FileText = ({ className }: { className?: string }) => <Svg className={className}><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></Svg>;
const Layers = ({ className }: { className?: string }) => <Svg className={className}><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></Svg>;
const MessageSquare = ({ className }: { className?: string }) => <Svg className={className}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></Svg>;
const Mic = ({ className }: { className?: string }) => <Svg className={className}><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></Svg>;
const Paperclip = ({ className }: { className?: string }) => <Svg className={className}><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></Svg>;
const Pencil = ({ className }: { className?: string }) => <Svg className={className}><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></Svg>;
const Plus = ({ className }: { className?: string }) => <Svg className={className}><path d="M5 12h14"/><path d="M12 5v14"/></Svg>;
const Reply = ({ className }: { className?: string }) => <Svg className={className}><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></Svg>;
const Search = ({ className }: { className?: string }) => <Svg className={className}><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></Svg>;
const Send = ({ className }: { className?: string }) => <Svg className={className}><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></Svg>;
const Settings = ({ className }: { className?: string }) => <Svg className={className}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></Svg>;
const Smile = ({ className }: { className?: string }) => <Svg className={className}><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></Svg>;
const StickerIcon = ({ className }: { className?: string }) => <Svg className={className}><path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><path d="M14 3v4a2 2 0 0 0 2 2h4"/></Svg>;
const Trash2 = ({ className }: { className?: string }) => <Svg className={className}><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></Svg>;
const Users = ({ className }: { className?: string }) => <Svg className={className}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></Svg>;
const X = ({ className }: { className?: string }) => <Svg className={className}><path d="M18 6 6 18"/><path d="m6 6 12 12"/></Svg>;

const QUICK_EMOJIS = ['👍', '❤️', '🙏', '😂', '👏', '🎉'];
const EDIT_WINDOW_MS = 10 * 60 * 1000;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export interface ChatsWorkspaceProps {
  apiBaseUrl: string;
  token: string;
  tenantId?: string | null;
  title?: string;
}

async function chatFetch<T>(
  apiBaseUrl: string,
  token: string,
  tenantId: string | null | undefined,
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const base = apiBaseUrl.replace(/\/$/, '');
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };
  const res = await fetch(`${base}${path}`, { ...options, headers, cache: 'no-store' });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `Request failed (${res.status})`;
    throw new Error(Array.isArray(msg) ? msg.join(', ') : String(msg));
  }
  return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
}

export function ChatsWorkspace({
  apiBaseUrl,
  token,
  tenantId,
  title = 'Chats',
}: ChatsWorkspaceProps) {
  const base = apiBaseUrl.replace(/\/$/, '');
  const [me, setMe] = useState<ChatMeIdentity | null>(null);
  const [rooms, setRooms] = useState<ChatRoomSummary[]>([]);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [stickers, setStickers] = useState<ChatStickerItem[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [scheduled, setScheduled] = useState<ScheduledChatMessageItem[]>([]);

  const [search, setSearch] = useState('');
  const [ticket, setTicket] = useState('');
  const [showRoomSearch, setShowRoomSearch] = useState(false);
  const [roomSearch, setRoomSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachmentMeta[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMessageItem | null>(null);
  const [editing, setEditing] = useState<ChatMessageItem | null>(null);
  const [reactPickerFor, setReactPickerFor] = useState<string | null>(null);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showTools) return;
    const onPointer = (e: PointerEvent) => { if (!toolsRef.current?.contains(e.target as Node)) setShowTools(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowTools(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [showTools]);
  const [typingText, setTypingText] = useState<string | null>(null);
  const [notifyEnabled, setNotifyEnabled] = useState(false);

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [syncingBatches, setSyncingBatches] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modals: direct chat | create group | group settings | poll | schedule
  const [modalMode, setModalMode] = useState<'none' | 'direct' | 'group' | 'groupSettings' | 'poll' | 'schedule'>('none');
  const [contactSearch, setContactSearch] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<Array<{ actorType: ChatActorType; actorId: string }>>([]);

  // Poll form
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollMultiple, setPollMultiple] = useState(false);

  // Schedule form
  const [schedBody, setSchedBody] = useState('');
  const [schedAt, setSchedAt] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const lastMsgIdRef = useRef<string | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef(0);

  const req = useCallback(
    <T,>(path: string, options?: RequestInit) => chatFetch<T>(apiBaseUrl, token, tenantId, path, options),
    [apiBaseUrl, token, tenantId]
  );

  // Files and live events open without a login header, so they use a ticket. It lasts 12 hours.
  useEffect(() => {
    if (!token) return;
    let stop = false;
    let timer = 0;
    const load = async () => {
      let wait = 10 * 60 * 60 * 1000;
      try {
        const data = await req<{ ticket: string }>('/chats/ticket', { method: 'POST' });
        if (!stop) setTicket(data.ticket);
      } catch {
        wait = 15_000;
      }
      if (!stop) timer = window.setTimeout(() => void load(), wait);
    };
    void load();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [req, token]);

  const attachmentUrl = useCallback(
    (id: string) => (ticket ? `${base}/chats/attachments/${id}?ticket=${encodeURIComponent(ticket)}` : undefined),
    [base, ticket]
  );

  const loadRooms = useCallback(async () => {
    try {
      const data = await req<ChatRoomSummary[]>('/chats/rooms');
      setRooms(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setError(e?.message || 'Could not load chats.');
    }
  }, [req]);

  const loadMessages = useCallback(
    async (roomId: string, markAsRead = false, q?: string) => {
      try {
        const params = new URLSearchParams({ limit: '50' });
        if (q?.trim()) params.set('q', q.trim());
        const page = await req<{ messages: ChatMessageItem[]; hasMore: boolean; nextBefore: string | null }>(
          `/chats/rooms/${roomId}/messages?${params.toString()}`
        );
        const list = Array.isArray(page?.messages) ? page.messages : [];
        setMessages(list);
        setHasMore(Boolean(page?.hasMore));
        setNextBefore(page?.nextBefore ?? null);
        const newest = list[list.length - 1];
        if (newest && newest.id !== lastMsgIdRef.current) {
          const isNewIncoming = lastMsgIdRef.current !== null && !newest.isMine;
          lastMsgIdRef.current = newest.id;
          setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
          if (isNewIncoming && notifyEnabled && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
            new Notification(newest.senderName, { body: newest.body || 'New message' });
          }
        }
        if (markAsRead && list.some((m) => !m.isMine)) {
          void req(`/chats/rooms/${roomId}/read`, { method: 'POST' }).catch(() => {});
          setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r)));
        }
      } catch (e: any) {
        setError(e?.message || 'Could not load messages.');
      }
    },
    [req, notifyEnabled]
  );

  const loadOlder = async () => {
    if (!activeRoomId || !nextBefore) return;
    try {
      const params = new URLSearchParams({ limit: '50', before: nextBefore });
      if (roomSearch.trim()) params.set('q', roomSearch.trim());
      const page = await req<{ messages: ChatMessageItem[]; hasMore: boolean; nextBefore: string | null }>(
        `/chats/rooms/${activeRoomId}/messages?${params.toString()}`
      );
      const older = Array.isArray(page?.messages) ? page.messages : [];
      setMessages((prev) => [...older, ...prev]);
      setHasMore(Boolean(page?.hasMore));
      setNextBefore(page?.nextBefore ?? null);
    } catch (e: any) {
      setError(e?.message || 'Could not load older messages.');
    }
  };

  const loadScheduled = useCallback(
    async (roomId: string) => {
      try {
        const list = await req<ScheduledChatMessageItem[]>(`/chats/rooms/${roomId}/scheduled`);
        setScheduled(Array.isArray(list) ? list : []);
      } catch {
        setScheduled([]);
      }
    },
    [req]
  );

  // Initial load
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      req<ChatMeIdentity>('/chats/me'),
      req<ChatRoomSummary[]>('/chats/rooms'),
      req<ChatContact[]>('/chats/contacts'),
      req<ChatStickerItem[]>('/chats/stickers').catch(() => []),
    ])
      .then(([meData, roomList, contactList, stickerList]) => {
        if (!active) return;
        setMe(meData);
        setRooms(Array.isArray(roomList) ? roomList : []);
        setContacts(Array.isArray(contactList) ? contactList : []);
        setStickers(Array.isArray(stickerList) ? stickerList : []);
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          setNotifyEnabled(true);
        }
      })
      .catch((e: any) => {
        if (active) setError(e?.message || 'Failed to initialize chats.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [req]);

  // Active room initial load
  useEffect(() => {
    if (!activeRoomId) {
      setMessages([]);
      setScheduled([]);
      setTypingText(null);
      lastMsgIdRef.current = null;
      return;
    }
    void loadMessages(activeRoomId, true, roomSearch);
    void loadScheduled(activeRoomId);
  }, [activeRoomId, roomSearch, loadMessages, loadScheduled]);

  // Real-time SSE + fallback polling
  useEffect(() => {
    if (!token) return;
    let es: EventSource | null = null;
    try {
      if (ticket) es = new EventSource(`${base}/chats/events?ticket=${encodeURIComponent(ticket)}`);
      es?.addEventListener('chat', (rawEvent) => {
        try {
          const ev = JSON.parse((rawEvent as MessageEvent).data);
          if (ev.type === 'typing' && ev.roomId === activeRoomId) {
            if (me && ev.payload?.actorKey === me.actorKey) return;
            setTypingText(`${ev.payload?.displayName || 'Someone'} is typing…`);
            if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
            typingTimerRef.current = window.setTimeout(() => setTypingText(null), 3500);
            return;
          }
          if (ev.type === 'room.read') {
            void loadRooms();
            return;
          }
          void loadRooms();
          if (activeRoomId && ev.roomId === activeRoomId) {
            void loadMessages(activeRoomId, true, roomSearch);
          }
        } catch {
          // ignore parse noise
        }
      });
    } catch {
      // EventSource unsupported -> fallback poll below handles sync
    }

    const pollId = setInterval(() => {
      void loadRooms();
      if (activeRoomId) void loadMessages(activeRoomId, true, roomSearch);
    }, 6000);

    return () => {
      es?.close();
      clearInterval(pollId);
    };
  }, [base, token, ticket, activeRoomId, roomSearch, me, loadRooms, loadMessages]);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) ?? null,
    [rooms, activeRoomId]
  );

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) => r.name.toLowerCase().includes(q) || (r.lastMessage?.body || '').toLowerCase().includes(q)
    );
  }, [rooms, search]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.roleLabel.toLowerCase().includes(q) ||
        (c.subtitle || '').toLowerCase().includes(q)
    );
  }, [contacts, contactSearch]);

  const toggleNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      setNotifyEnabled(perm === 'granted');
    } else if (Notification.permission === 'granted') {
      setNotifyEnabled((prev) => !prev);
    } else {
      setError('Browser notifications are blocked in browser settings.');
    }
  };

  const handleSyncBatches = async () => {
    if (syncingBatches) return;
    setSyncingBatches(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await req<{ created: number; synced: number }>('/chats/sync-batches', { method: 'POST' });
      setStatusMsg(`Batch groups synced (${res.created} new, ${res.synced} updated).`);
      await loadRooms();
    } catch (e: any) {
      setError(e?.message || 'Could not sync batch groups.');
    } finally {
      setSyncingBatches(false);
    }
  };

  const handleStartDirect = async (contact: ChatContact) => {
    setError(null);
    try {
      const room = await req<ChatRoomSummary>('/chats/rooms/direct', {
        method: 'POST',
        body: JSON.stringify({ targetActorType: contact.actorType, targetActorId: contact.actorId }),
      });
      setModalMode('none');
      setContactSearch('');
      await loadRooms();
      setActiveRoomId(room.id);
    } catch (e: any) {
      setError(e?.message || 'Could not start chat.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (groupName.trim().length < 2 || selectedMembers.length === 0) return;
    setError(null);
    try {
      const room = await req<ChatRoomSummary>('/chats/rooms/group', {
        method: 'POST',
        body: JSON.stringify({
          name: groupName.trim(),
          description: groupDesc.trim() || null,
          members: selectedMembers,
        }),
      });
      setModalMode('none');
      setGroupName('');
      setGroupDesc('');
      setSelectedMembers([]);
      setContactSearch('');
      await loadRooms();
      setActiveRoomId(room.id);
    } catch (err: any) {
      setError(err?.message || 'Could not create group.');
    }
  };

  const handleUpdateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId || groupName.trim().length < 2) return;
    setError(null);
    try {
      await req(`/chats/rooms/${activeRoomId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: groupName.trim(), description: groupDesc.trim() || null }),
      });
      setStatusMsg('Group details updated.');
      await loadRooms();
    } catch (err: any) {
      setError(err?.message || 'Could not update group.');
    }
  };

  const handleAddMember = async (c: ChatContact) => {
    if (!activeRoomId) return;
    try {
      await req(`/chats/rooms/${activeRoomId}/participants`, {
        method: 'POST',
        body: JSON.stringify({ actorType: c.actorType, actorId: c.actorId }),
      });
      await loadRooms();
    } catch (err: any) {
      setError(err?.message || 'Could not add member.');
    }
  };

  const handleRemoveMember = async (participantId: string) => {
    if (!activeRoomId) return;
    try {
      const res = await req<{ left: boolean }>(`/chats/rooms/${activeRoomId}/participants/${participantId}`, {
        method: 'DELETE',
      });
      if (res.left) {
        setActiveRoomId(null);
        setModalMode('none');
      }
      await loadRooms();
    } catch (err: any) {
      setError(err?.message || 'Could not update group membership.');
    }
  };

  const handleToggleAdmin = async (participantId: string) => {
    if (!activeRoomId) return;
    try {
      await req(`/chats/rooms/${activeRoomId}/participants/${participantId}/admin`, { method: 'PATCH' });
      await loadRooms();
    } catch (err: any) {
      setError(err?.message || 'Could not update admin role.');
    }
  };

  const uploadOneFile = async (file: Blob, fileName: string, mimeType: string) => {
    if (!activeRoomId) return null;
    setUploading(true);
    setError(null);
    try {
      const contentBase64 = await fileToBase64(file);
      return await req<ChatAttachmentMeta>(`/chats/rooms/${activeRoomId}/attachments`, {
        method: 'POST',
        body: JSON.stringify({ fileName, mimeType, contentBase64 }),
      });
    } catch (err: any) {
      setError(err?.message || 'Attachment upload failed.');
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !activeRoomId) return;
    const uploaded = await uploadOneFile(f, f.name, f.type || 'application/octet-stream');
    if (uploaded) setPendingAttachments((prev) => [...prev, uploaded]);
  };

  const toggleVoiceRecording = async () => {
    if (!activeRoomId) return;
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      audioChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          const att = await uploadOneFile(blob, `voice-${Date.now()}.webm`, blob.type || 'audio/webm');
          if (att) {
            await req(`/chats/rooms/${activeRoomId}/messages`, {
              method: 'POST',
              body: JSON.stringify({ kind: 'VOICE', body: 'Voice note', attachments: [att] }),
            });
            await Promise.all([loadMessages(activeRoomId, true, roomSearch), loadRooms()]);
          }
        }
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  };

  const notifyTyping = () => {
    if (!activeRoomId) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      void req(`/chats/rooms/${activeRoomId}/typing`, { method: 'POST' }).catch(() => {});
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeRoomId || sending) return;
    if (!draft.trim() && pendingAttachments.length === 0) return;
    setSending(true);
    setError(null);
    try {
      if (editing) {
        await req(`/chats/rooms/${activeRoomId}/messages/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ body: draft.trim() }),
        });
        setEditing(null);
      } else {
        await req(`/chats/rooms/${activeRoomId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            kind: 'TEXT',
            body: draft.trim(),
            attachments: pendingAttachments,
            replyToId: replyTo?.id ?? null,
          }),
        });
        setReplyTo(null);
        setPendingAttachments([]);
      }
      setDraft('');
      await Promise.all([loadMessages(activeRoomId, true, roomSearch), loadRooms()]);
    } catch (err: any) {
      setError(err?.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSendSticker = async (s: ChatStickerItem) => {
    if (!activeRoomId) return;
    setShowStickerPicker(false);
    try {
      await req(`/chats/rooms/${activeRoomId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'STICKER', body: s.emoji, stickerId: s.id }),
      });
      await Promise.all([loadMessages(activeRoomId, true, roomSearch), loadRooms()]);
    } catch (err: any) {
      setError(err?.message || 'Could not send sticker.');
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId) return;
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (pollQuestion.trim().length < 2 || cleanOpts.length < 2) return;
    try {
      await req(`/chats/rooms/${activeRoomId}/polls`, {
        method: 'POST',
        body: JSON.stringify({ question: pollQuestion.trim(), options: cleanOpts, allowMultiple: pollMultiple }),
      });
      setModalMode('none');
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollMultiple(false);
      await Promise.all([loadMessages(activeRoomId, true, roomSearch), loadRooms()]);
    } catch (err: any) {
      setError(err?.message || 'Could not create poll.');
    }
  };

  const handleVotePoll = async (pollId: string, optionId: string) => {
    if (!activeRoomId) return;
    try {
      const updated = await req<ChatMessageItem>(`/chats/rooms/${activeRoomId}/polls/${pollId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      });
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err: any) {
      setError(err?.message || 'Could not vote.');
    }
  };

  const handleScheduleMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId || !schedBody.trim() || !schedAt) return;
    try {
      await req(`/chats/rooms/${activeRoomId}/scheduled`, {
        method: 'POST',
        body: JSON.stringify({ body: schedBody.trim(), scheduledFor: new Date(schedAt).toISOString() }),
      });
      setSchedBody('');
      setStatusMsg('Message scheduled.');
      await loadScheduled(activeRoomId);
    } catch (err: any) {
      setError(err?.message || 'Could not schedule message.');
    }
  };

  const handleCancelScheduled = async (scheduledId: string) => {
    if (!activeRoomId) return;
    try {
      await req(`/chats/rooms/${activeRoomId}/scheduled/${scheduledId}`, { method: 'DELETE' });
      await loadScheduled(activeRoomId);
    } catch (err: any) {
      setError(err?.message || 'Could not cancel scheduled message.');
    }
  };

  const handleCreateReminderFromMsg = async (msgId: string) => {
    if (!activeRoomId) return;
    try {
      const res = await req<{ title: string }>(`/chats/rooms/${activeRoomId}/messages/${msgId}/reminder`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setStatusMsg(`Reminder saved: "${res.title}" (see Reminders).`);
    } catch (err: any) {
      setError(err?.message || 'Could not create reminder.');
    }
  };

  const handleDelete = async (msg: ChatMessageItem) => {
    if (!activeRoomId) return;
    try {
      await req(`/chats/rooms/${activeRoomId}/messages/${msg.id}`, { method: 'DELETE' });
      await Promise.all([loadMessages(activeRoomId, false, roomSearch), loadRooms()]);
    } catch (err: any) {
      setError(err?.message || 'Could not delete message.');
    }
  };

  const handleReact = async (msgId: string, emoji: string) => {
    if (!activeRoomId) return;
    setReactPickerFor(null);
    try {
      const updated = await req<ChatMessageItem>(`/chats/rooms/${activeRoomId}/messages/${msgId}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
    } catch (err: any) {
      setError(err?.message || 'Could not react to message.');
    }
  };

  const isStaff = me?.actorType === 'STAFF';
  const totalUnread = rooms.reduce((sum, r) => sum + (r.unreadCount || 0), 0);

  useEffect(() => {
    if (loading || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('yogaos-chats-unread', { detail: { totalUnread } }));
  }, [loading, totalUnread]);
  const myParticipant = activeRoom?.participants.find(
    (p) => me && p.actorType === me.actorType && p.actorId === me.actorId
  );
  const canManageGroup = Boolean(
    activeRoom?.kind === 'GROUP' && (myParticipant?.isAdmin || me?.roleLabel === 'Owner')
  );

  const openSchedule = () => {
    const d = new Date(Date.now() + 30 * 60 * 1000);
    d.setSeconds(0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    setSchedAt(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
    setSchedBody(draft);
    setModalMode('schedule');
  };
  const tools = [
    { label: 'Photo, PDF or audio', Icon: Paperclip, color: 'bg-violet-600', disabled: uploading, run: () => fileInputRef.current?.click() },
    { label: 'Sticker', Icon: StickerIcon, color: 'bg-emerald-600', disabled: false, run: () => setShowStickerPicker((p) => !p) },
    { label: 'Poll', Icon: BarChart2, color: 'bg-amber-600', disabled: false, run: () => setModalMode('poll') },
    { label: 'Schedule message', Icon: Clock, color: 'bg-sky-600', disabled: false, run: openSchedule },
  ];

  return (
    <div className="flex h-[var(--chat-height,calc(100dvh-140px))] min-h-[var(--chat-min-height,560px)] w-full overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-sm dark:border-stone-800 dark:bg-stone-950">
      {/* Left Sidebar: Rooms List */}
      <aside
        className={`flex w-full flex-col border-r border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-950 md:w-[330px] lg:w-[360px] md:shrink-0 ${
          activeRoomId ? 'hidden md:flex' : 'flex animate-fade-in'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-stone-200 px-3.5 py-3 dark:border-stone-800">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100">{title}</h1>
            {totalUnread > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
                {totalUnread}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {isStaff && (
              <button
                type="button"
                onClick={() => void handleSyncBatches()}
                disabled={syncingBatches}
                title="Auto-create/sync group chats for active Batches"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2 text-[11px] font-semibold text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
              >
                <Layers className="h-3.5 w-3.5" />
                {syncingBatches ? '…' : 'Batches'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setModalMode('direct');
                setContactSearch('');
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2 text-[11px] font-semibold text-stone-700 hover:border-emerald-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Chat
            </button>
            {isStaff && (
              <button
                type="button"
                onClick={() => {
                  setModalMode('group');
                  setGroupName('');
                  setGroupDesc('');
                  setContactSearch('');
                  setSelectedMembers([]);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-700 px-2 text-[11px] font-semibold text-white hover:bg-emerald-800"
              >
                <Users className="h-3.5 w-3.5" />
                Group
              </button>
            )}
          </div>
        </div>

        <div className="border-b border-stone-100 p-2.5 dark:border-stone-800/80">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-stone-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats…"
              className="w-full rounded-xl border border-stone-200 bg-stone-50 py-1.5 pl-8 pr-3 text-xs text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-800 dark:bg-stone-900 dark:text-stone-100"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <p className="p-6 text-center text-xs text-stone-500">Loading chats…</p>
          ) : filteredRooms.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
              <MessageSquare className="h-8 w-8 text-stone-300 dark:text-stone-700" />
              <p className="text-xs font-medium text-stone-600 dark:text-stone-400">No conversations yet</p>
              <button
                type="button"
                onClick={() => setModalMode('direct')}
                className="mt-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Start a conversation
              </button>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {filteredRooms.map((r) => {
                const isActive = r.id === activeRoomId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setActiveRoomId(r.id);
                      setReplyTo(null);
                      setEditing(null);
                      setPendingAttachments([]);
                      setDraft('');
                      setRoomSearch('');
                      setShowRoomSearch(false);
                    }}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                      isActive ? 'bg-emerald-50/90 dark:bg-emerald-950/40' : 'hover:bg-stone-50 dark:hover:bg-stone-900/60'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`flex h-11 w-11 items-center justify-center rounded-full text-xs font-bold ${
                          r.kind === 'GROUP'
                            ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        }`}
                      >
                        {r.kind === 'GROUP' ? <Users className="h-4 w-4" /> : initials(r.name)}
                      </div>
                      {r.kind === 'DIRECT' && r.peer?.online && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 dark:border-stone-950" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">{r.name}</span>
                        <span className="shrink-0 text-[10px] text-stone-400">
                          {formatTime(r.lastMessage?.createdAt || r.lastMessageAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-stone-500 dark:text-stone-400">
                          {r.lastMessage
                            ? `${r.kind === 'GROUP' ? `${r.lastMessage.senderName}: ` : ''}${r.lastMessage.body}`
                            : r.kind === 'GROUP'
                            ? `${r.participants.length} members`
                            : r.peer?.roleLabel || 'Direct chat'}
                        </p>
                        {r.unreadCount > 0 && (
                          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
                            {r.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Right Pane: Active Conversation */}
      <section className={`flex min-w-0 flex-1 flex-col bg-[#f4f1ea] dark:bg-stone-900 ${activeRoomId ? 'flex animate-tab-enter' : 'hidden md:flex'}`}>
        {!activeRoom ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-stone-50 p-8 text-center dark:bg-stone-950/60">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <MessageSquare className="h-8 w-8" />
            </div>
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">YogaOS Studio Chats</h2>
            <p className="max-w-sm text-xs text-stone-500 dark:text-stone-400">
              Direct messages, batch groups, voice notes, attachments, polls, scheduled messages &amp; live sync across Owner, Teachers, and Students.
            </p>
          </div>
        ) : (
          <>
            <header className="flex items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2.5 dark:border-stone-800 dark:bg-stone-950">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveRoomId(null)}
                  className="rounded-lg p-1.5 text-stone-600 hover:bg-stone-100 md:hidden dark:text-stone-300"
                  aria-label="Back to chats"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {activeRoom.kind === 'GROUP' ? <Users className="h-4 w-4" /> : initials(activeRoom.name)}
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-stone-900 dark:text-stone-100">{activeRoom.name}</h2>
                  <p className="truncate text-[11px] text-emerald-700 dark:text-emerald-400">
                    {typingText
                      ? typingText
                      : activeRoom.kind === 'GROUP'
                      ? `${activeRoom.participants.length} participants${activeRoom.batchId ? ' · Batch group' : ''}`
                      : activeRoom.peer?.online
                      ? `Online · ${activeRoom.peer.roleLabel}`
                      : activeRoom.peer?.lastSeenAt
                      ? `Last seen ${formatTime(activeRoom.peer.lastSeenAt)} · ${activeRoom.peer.roleLabel}`
                      : activeRoom.peer?.roleLabel || 'Direct chat'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Search in conversation"
                  onClick={() => setShowRoomSearch((p) => !p)}
                  className={`rounded-lg p-2 ${showRoomSearch ? 'bg-emerald-50 text-emerald-700' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300'}`}
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title={notifyEnabled ? 'Desktop notifications active' : 'Enable desktop notifications'}
                  onClick={() => void toggleNotifications()}
                  className={`rounded-lg p-2 ${notifyEnabled ? 'bg-emerald-50 text-emerald-700' : 'text-stone-600 hover:bg-stone-100 dark:text-stone-300'}`}
                >
                  <Bell className="h-4 w-4" />
                </button>
                {activeRoom.kind === 'GROUP' && (
                  <button
                    type="button"
                    title="Group details & members"
                    onClick={() => {
                      setGroupName(activeRoom.name);
                      setGroupDesc(activeRoom.description || '');
                      setContactSearch('');
                      setModalMode('groupSettings');
                    }}
                    className="rounded-lg p-2 text-stone-600 hover:bg-stone-100 dark:text-stone-300"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                )}
              </div>
            </header>

            {showRoomSearch && (
              <div className="border-b border-stone-200 bg-white px-4 py-2 dark:border-stone-800 dark:bg-stone-950">
                <input
                  type="text"
                  value={roomSearch}
                  onChange={(e) => setRoomSearch(e.target.value)}
                  placeholder="Search messages inside this chat…"
                  className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-900"
                />
              </div>
            )}

            {statusMsg && (
              <Toast variant="success" onClose={() => setStatusMsg(null)}>{statusMsg}</Toast>
            )}
            {error && (
              <Toast variant="error" onClose={() => setError(null)}>{error}</Toast>
            )}

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-6 space-y-2.5">
              {hasMore && (
                <div className="text-center pb-2">
                  <button
                    type="button"
                    onClick={() => void loadOlder()}
                    className="rounded-full border border-stone-300 bg-white px-3 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Load older messages
                  </button>
                </div>
              )}

              {messages.length === 0 ? (
                <p className="py-12 text-center text-xs text-stone-500">No messages yet. Say namaste!</p>
              ) : (
                messages.map((m) => {
                  const canEdit =
                    m.isMine &&
                    !m.deletedAt &&
                    m.kind === 'TEXT' &&
                    Date.now() - new Date(m.createdAt).getTime() <= EDIT_WINDOW_MS;
                  const canDelete = !m.deletedAt && (m.isMine || me?.roleLabel === 'Owner');
                  const reactionEntries = Object.entries(m.reactions || {});

                  return (
                    <div key={m.id} className={`group flex flex-col animate-fade-in ${m.isMine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`relative max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 shadow-xs transition-shadow hover:shadow-sm ${
                          m.kind === 'STICKER' && !m.deletedAt
                            ? 'bg-transparent shadow-none'
                            : m.isMine
                            ? 'rounded-tr-sm bg-[#d9fdd3] text-stone-900 dark:bg-emerald-900 dark:text-stone-100'
                            : 'rounded-tl-sm bg-white text-stone-900 dark:bg-stone-800 dark:text-stone-100'
                        }`}
                      >
                        {!m.isMine && activeRoom.kind === 'GROUP' && (
                          <p className="mb-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {m.senderName}
                          </p>
                        )}
                        {m.replyTo && (
                          <div className="mb-1.5 rounded-lg border-l-2 border-emerald-600 bg-black/5 px-2 py-1 text-[11px] dark:bg-white/10">
                            <p className="font-semibold text-emerald-800 dark:text-emerald-300">{m.replyTo.senderName}</p>
                            <p className="truncate opacity-80">{m.replyTo.body}</p>
                          </div>
                        )}

                        {/* Attachments */}
                        {m.attachments.length > 0 && (
                          <div className="mb-1.5 space-y-1.5">
                            {m.attachments.map((att) => {
                              const url = attachmentUrl(att.id);
                              if (att.kind === 'IMAGE') {
                                return (
                                  <a key={att.id} href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg">
                                    <img src={url} alt={att.fileName} className="max-h-60 w-auto rounded-lg object-cover" />
                                  </a>
                                );
                              }
                              if (att.kind === 'AUDIO') {
                                return (
                                  <audio key={att.id} controls src={url} className="h-9 max-w-[260px]" />
                                );
                              }
                              if (att.kind === 'VIDEO') {
                                return <video key={att.id} controls src={url} className="max-h-56 rounded-lg" />;
                              }
                              return (
                                <a
                                  key={att.id}
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex items-center gap-2 rounded-lg border border-black/10 bg-black/5 px-2.5 py-2 text-xs hover:bg-black/10"
                                >
                                  <FileText className="h-4 w-4 shrink-0 text-emerald-700" />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate font-medium">{att.fileName}</p>
                                    <p className="text-[10px] opacity-70">{formatBytes(att.sizeBytes)}</p>
                                  </div>
                                </a>
                              );
                            })}
                          </div>
                        )}

                        {/* Poll */}
                        {m.poll ? (
                          <div className="min-w-[230px] space-y-2 py-0.5">
                            <p className="text-sm font-bold">{m.poll.question}</p>
                            <p className="text-[10px] opacity-70">
                              {m.poll.allowMultiple ? 'Multiple choice' : 'Single choice'} · {m.poll.totalVotes} vote(s)
                            </p>
                            <div className="space-y-1.5">
                              {m.poll.options.map((opt) => {
                                const pct = m.poll!.totalVotes > 0 ? Math.round((opt.voteCount / m.poll!.totalVotes) * 100) : 0;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => void handleVotePoll(m.poll!.id, opt.id)}
                                    className={`relative w-full overflow-hidden rounded-lg border px-2.5 py-1.5 text-left text-xs ${
                                      opt.votedByMe
                                        ? 'border-emerald-600 bg-emerald-100/70 font-semibold dark:bg-emerald-950/60'
                                        : 'border-stone-300/80 bg-white/70 dark:border-stone-700 dark:bg-stone-900/50'
                                    }`}
                                  >
                                    <div
                                      className="absolute inset-y-0 left-0 bg-emerald-500/15"
                                      style={{ width: `${pct}%` }}
                                    />
                                    <div className="relative flex items-center justify-between gap-2">
                                      <span>{opt.text}</span>
                                      <span className="text-[10px] opacity-80">{opt.voteCount}</span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : m.kind === 'STICKER' && !m.deletedAt ? (
                          <div className="text-5xl leading-none py-1">{m.body}</div>
                        ) : (
                          m.body && (
                            <p className={`whitespace-pre-wrap break-words text-sm leading-relaxed ${m.deletedAt ? 'italic text-stone-500' : ''}`}>
                              {m.body}
                            </p>
                          )
                        )}

                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-stone-500 dark:text-stone-400">
                          {m.editedAt && !m.deletedAt && <span>edited</span>}
                          <span>{formatTime(m.createdAt)}</span>
                          {m.isMine &&
                            (() => {
                              const others = activeRoom.participants.filter(
                                (p) => !(me && p.actorType === me.actorType && p.actorId === me.actorId)
                              );
                              const createdMs = new Date(m.createdAt).getTime();
                              const isRead =
                                others.length > 0 &&
                                others.every((p) => new Date(p.lastReadAt).getTime() >= createdMs);
                              return (
                                <span title={isRead ? 'Read' : 'Delivered'}>
                                  <CheckCheck
                                    className={`h-3.5 w-3.5 ${
                                      isRead
                                        ? 'text-sky-500 dark:text-sky-400'
                                        : 'text-stone-400 dark:text-stone-500'
                                    }`}
                                  />
                                </span>
                              );
                            })()}
                        </div>

                        {/* Quick Message Actions */}
                        {!m.deletedAt && (
                          <div
                            className={`absolute top-1 z-10 hidden items-center gap-0.5 rounded-lg border border-stone-200 bg-white p-0.5 shadow-sm group-hover:flex dark:border-stone-700 dark:bg-stone-900 ${
                              m.isMine ? 'right-full mr-1.5' : 'left-full ml-1.5'
                            }`}
                          >
                            <button type="button" title="Reply" onClick={() => { setEditing(null); setReplyTo(m); }} className="rounded p-1 text-stone-600 hover:bg-stone-100">
                              <Reply className="h-3.5 w-3.5" />
                            </button>
                            <button type="button" title="React" onClick={() => setReactPickerFor((p) => (p === m.id ? null : m.id))} className="rounded p-1 text-stone-600 hover:bg-stone-100">
                              <Smile className="h-3.5 w-3.5" />
                            </button>
                            {isStaff && (
                              <button type="button" title="Save as Reminder" onClick={() => void handleCreateReminderFromMsg(m.id)} className="rounded p-1 text-emerald-700 hover:bg-emerald-50">
                                <Bell className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canEdit && (
                              <button type="button" title="Edit" onClick={() => { setReplyTo(null); setEditing(m); setDraft(m.body); }} className="rounded p-1 text-stone-600 hover:bg-stone-100">
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button type="button" title="Delete" onClick={() => void handleDelete(m)} className="rounded p-1 text-rose-600 hover:bg-rose-50">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        {reactPickerFor === m.id && (
                          <div className={`absolute -top-9 z-20 flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-1 shadow-md dark:border-stone-700 dark:bg-stone-900 ${m.isMine ? 'right-0' : 'left-0'}`}>
                            {QUICK_EMOJIS.map((em) => (
                              <button key={em} type="button" onClick={() => void handleReact(m.id, em)} className="text-base hover:scale-125 transition-transform">
                                {em}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {reactionEntries.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1 px-1">
                          {reactionEntries.map(([emoji, users]) => {
                            const reacted = Boolean(me && users.includes(me.actorKey));
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => void handleReact(m.id, emoji)}
                                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium shadow-xs ${
                                  reacted
                                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                                    : 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300'
                                }`}
                              >
                                <span>{emoji}</span>
                                <span>{users.length}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>

            {/* Composer & Tools */}
            <footer className="relative border-t border-stone-200 bg-[#f0f2f5] p-2 sm:p-3 dark:border-stone-800 dark:bg-stone-950">
              {showStickerPicker && (
                <div className="mb-2 flex flex-wrap gap-2 rounded-xl border border-stone-200 bg-white p-2.5 shadow-md dark:border-stone-700 dark:bg-stone-900">
                  {stickers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      title={s.name}
                      onClick={() => void handleSendSticker(s)}
                      className="flex flex-col items-center rounded-lg px-2 py-1 hover:bg-stone-100 dark:hover:bg-stone-800"
                    >
                      <span className="text-2xl">{s.emoji}</span>
                      <span className="text-[10px] text-stone-500">{s.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {(replyTo || editing) && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border-l-4 border-emerald-600 bg-white px-3 py-1.5 text-xs dark:bg-stone-900">
                  <div className="min-w-0">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {editing ? 'Editing message' : `Replying to ${replyTo?.senderName}`}
                    </p>
                    <p className="truncate text-stone-600 dark:text-stone-400">{editing ? editing.body : replyTo?.body}</p>
                  </div>
                  <button type="button" onClick={() => { setReplyTo(null); setEditing(null); if (editing) setDraft(''); }} className="rounded p-1 text-stone-500">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {pendingAttachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {pendingAttachments.map((a) => (
                    <span key={a.id} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-xs">
                      <Paperclip className="h-3 w-3 text-emerald-700" />
                      <span className="max-w-[140px] truncate">{a.fileName}</span>
                      <button type="button" onClick={() => setPendingAttachments((p) => p.filter((x) => x.id !== a.id))}>
                        <X className="h-3 w-3 text-stone-500" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <input ref={fileInputRef} type="file" className="hidden" onChange={(e) => void handleFilePicked(e)} />

              <form onSubmit={(e) => void handleSend(e)} className="flex items-end gap-1.5">
                {/* Phones: one button opens the tools, so that the text box keeps the width. */}
                <div ref={toolsRef} className="relative shrink-0 sm:hidden">
                  <button
                    type="button"
                    aria-label="Attach or add"
                    aria-haspopup="menu"
                    aria-expanded={showTools}
                    onClick={() => setShowTools((p) => !p)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full text-stone-600 hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-stone-800"
                  >
                    <Plus className={`h-6 w-6 transition-transform ${showTools ? 'rotate-45' : ''}`} />
                  </button>
                  {showTools && (
                    <div role="menu" className="absolute bottom-full left-0 z-30 mb-3 w-56 overflow-hidden rounded-2xl border border-stone-200 bg-white py-1.5 shadow-xl dark:border-stone-700 dark:bg-stone-900">
                      {tools.map(({ label, Icon, color, disabled, run }) => (
                        <button
                          key={label}
                          type="button"
                          role="menuitem"
                          disabled={disabled}
                          onClick={() => {
                            setShowTools(false);
                            run();
                          }}
                          className="flex min-h-[48px] w-full items-center gap-3 px-3.5 text-left text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50 dark:text-stone-100 dark:hover:bg-stone-800"
                        >
                          <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${color}`}>
                            <Icon className="h-4 w-4" />
                          </span>
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {tools.map(({ label, Icon, disabled, run }) => (
                  <button
                    key={label}
                    type="button"
                    title={label}
                    aria-label={label}
                    disabled={disabled}
                    onClick={run}
                    className="hidden h-10 w-9 shrink-0 items-center justify-center rounded-full text-stone-600 hover:bg-stone-200/70 disabled:opacity-50 sm:inline-flex dark:text-stone-300"
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                ))}

                <textarea
                  rows={1}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    notifyTyping();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={editing ? 'Edit message…' : recording ? 'Recording voice note…' : 'Type a message…'}
                  title="Type @ to mention someone"
                  className="max-h-32 min-h-[44px] min-w-0 flex-1 resize-none rounded-3xl border border-stone-300 bg-white px-4 py-2.5 text-base [field-sizing:content] sm:min-h-0 sm:rounded-2xl sm:text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                />

                {!draft.trim() && pendingAttachments.length === 0 ? (
                  <button
                    type="button"
                    title={recording ? 'Stop and send voice note' : 'Record voice note'}
                    onClick={() => void toggleVoiceRecording()}
                    className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10 text-white ${
                      recording ? 'animate-pulse bg-rose-600' : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    <Mic className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={sending}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10 bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
                    aria-label="Send message"
                  >
                    {editing ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                  </button>
                )}
              </form>
            </footer>
          </>
        )}
      </section>

      {/* Modals: Direct / Group / Group Settings / Poll / Schedule */}
      {modalMode !== 'none' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[88vh] w-full max-w-md flex-col rounded-2xl bg-white p-5 shadow-xl dark:bg-stone-900">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                {modalMode === 'direct'
                  ? 'Start New Chat'
                  : modalMode === 'group'
                  ? 'Create Group Chat'
                  : modalMode === 'groupSettings'
                  ? 'Group Info & Members'
                  : modalMode === 'poll'
                  ? 'Create Poll'
                  : 'Scheduled Messages'}
              </h3>
              <button type="button" onClick={() => setModalMode('none')} className="rounded p-1 text-stone-500 hover:bg-stone-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            {(modalMode === 'direct' || modalMode === 'group') && (
              <>
                {modalMode === 'group' && (
                  <div className="mb-3 space-y-2">
                    <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-950" />
                    <input type="text" value={groupDesc} onChange={(e) => setGroupDesc(e.target.value)} placeholder="Description (optional)" className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-950" />
                  </div>
                )}
                <input type="text" value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} placeholder="Search people…" className="mb-2 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs dark:border-stone-700 dark:bg-stone-950" />
                <div className="flex-1 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800">
                  {filteredContacts.map((c) => {
                    const checked = selectedMembers.some((m) => m.actorType === c.actorType && m.actorId === c.actorId);
                    return (
                      <button
                        key={`${c.actorType}:${c.actorId}`}
                        type="button"
                        onClick={() => {
                          if (modalMode === 'direct') void handleStartDirect(c);
                          else setSelectedMembers((p) => (checked ? p.filter((m) => !(m.actorType === c.actorType && m.actorId === c.actorId)) : [...p, { actorType: c.actorType, actorId: c.actorId }]));
                        }}
                        className={`flex w-full items-center justify-between gap-2 px-2 py-2.5 text-left hover:bg-stone-50 ${checked ? 'bg-emerald-50' : ''}`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{c.displayName}</p>
                          <p className="truncate text-[11px] text-stone-500">{c.roleLabel}{c.subtitle ? ` · ${c.subtitle}` : ''}</p>
                        </div>
                        {modalMode === 'group' && (
                          <span className={`flex h-5 w-5 items-center justify-center rounded border ${checked ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-stone-300'}`}>
                            {checked && <Check className="h-3 w-3" />}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {modalMode === 'group' && (
                  <div className="mt-3 flex items-center justify-between border-t pt-3">
                    <span className="text-xs text-stone-500">{selectedMembers.length} selected</span>
                    <button type="button" disabled={groupName.trim().length < 2 || selectedMembers.length === 0} onClick={(e) => void handleCreateGroup(e)} className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                      Create Group
                    </button>
                  </div>
                )}
              </>
            )}

            {modalMode === 'groupSettings' && activeRoom && (
              <div className="flex-1 overflow-y-auto space-y-4">
                {canManageGroup && (
                  <form onSubmit={(e) => void handleUpdateGroup(e)} className="space-y-2 border-b pb-3">
                    <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm" />
                    <input type="text" value={groupDesc} onChange={(e) => setGroupDesc(e.target.value)} placeholder="Description" className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs" />
                    <button type="submit" className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">Save Group Info</button>
                  </form>
                )}

                <div>
                  <p className="mb-1.5 text-xs font-semibold text-stone-600">Participants ({activeRoom.participants.length})</p>
                  <div className="divide-y divide-stone-100">
                    {activeRoom.participants.map((p) => {
                      const isSelf = me && p.actorType === me.actorType && p.actorId === me.actorId;
                      return (
                        <div key={p.id} className="flex items-center justify-between py-2 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-medium">{p.displayName} {p.isAdmin && <span className="text-[10px] text-emerald-700">(Admin)</span>}</p>
                            <p className="text-[10px] text-stone-500">{p.roleLabel}{p.online ? ' · Online' : ''}</p>
                          </div>
                          <div className="flex gap-1">
                            {canManageGroup && !isSelf && (
                              <button type="button" onClick={() => void handleToggleAdmin(p.id)} className="rounded border px-2 py-0.5 text-[10px]">
                                {p.isAdmin ? 'Demote' : 'Admin'}
                              </button>
                            )}
                            {(canManageGroup || isSelf) && (
                              <button type="button" onClick={() => void handleRemoveMember(p.id)} className="rounded border border-rose-200 px-2 py-0.5 text-[10px] text-rose-600">
                                {isSelf ? 'Leave' : 'Remove'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {canManageGroup && (
                  <div className="border-t pt-3">
                    <p className="mb-1.5 text-xs font-semibold text-stone-600">Add Member</p>
                    <input type="text" value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} placeholder="Search studio people…" className="mb-2 w-full rounded-lg border px-2.5 py-1 text-xs" />
                    <div className="max-h-36 overflow-y-auto divide-y divide-stone-100">
                      {filteredContacts
                        .filter((c) => !activeRoom.participants.some((p) => p.actorType === c.actorType && p.actorId === c.actorId))
                        .map((c) => (
                          <button key={`${c.actorType}:${c.actorId}`} type="button" onClick={() => void handleAddMember(c)} className="flex w-full items-center justify-between py-1.5 text-xs hover:bg-stone-50">
                            <span>{c.displayName} ({c.roleLabel})</span>
                            <span className="text-emerald-700 font-semibold">+ Add</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {modalMode === 'poll' && (
              <form onSubmit={(e) => void handleCreatePoll(e)} className="space-y-3">
                <input type="text" required value={pollQuestion} onChange={(e) => setPollQuestion(e.target.value)} placeholder="Ask a question…" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                <div className="space-y-1.5">
                  {pollOptions.map((opt, idx) => (
                    <input
                      key={idx}
                      type="text"
                      required={idx < 2}
                      value={opt}
                      onChange={(e) => setPollOptions((p) => p.map((x, i) => (i === idx ? e.target.value : x)))}
                      placeholder={`Option ${idx + 1}`}
                      className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs"
                    />
                  ))}
                  {pollOptions.length < 6 && (
                    <button type="button" onClick={() => setPollOptions((p) => [...p, ''])} className="text-xs font-semibold text-emerald-700">
                      + Add option
                    </button>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={pollMultiple} onChange={(e) => setPollMultiple(e.target.checked)} />
                  Allow multiple answers
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setModalMode('none')} className="rounded-lg border px-3 py-1.5 text-xs">Cancel</button>
                  <button type="submit" className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white">Send Poll</button>
                </div>
              </form>
            )}

            {modalMode === 'schedule' && (
              <div className="flex-1 overflow-y-auto space-y-4">
                <form onSubmit={(e) => void handleScheduleMessage(e)} className="space-y-2 border-b pb-3">
                  <textarea rows={2} required value={schedBody} onChange={(e) => setSchedBody(e.target.value)} placeholder="Message to send automatically…" className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm" />
                  <input type="datetime-local" required value={schedAt} onChange={(e) => setSchedAt(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs" />
                  <button type="submit" className="rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white">Schedule Send</button>
                </form>
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-stone-600">Pending Scheduled ({scheduled.length})</p>
                  {scheduled.length === 0 ? (
                    <p className="text-xs text-stone-400">No pending scheduled messages.</p>
                  ) : (
                    <div className="space-y-2">
                      {scheduled.map((s) => (
                        <div key={s.id} className="flex items-start justify-between gap-2 rounded-lg border p-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium truncate">{s.body}</p>
                            <p className="text-[10px] text-stone-500">{new Date(s.scheduledFor).toLocaleString()}</p>
                          </div>
                          <button type="button" onClick={() => void handleCancelScheduled(s.id)} className="text-rose-600 text-[11px]">Cancel</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
