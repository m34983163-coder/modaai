'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Markdown from './Markdown';
import LevelSheet from './LevelSheet';
import { getLevel, getTrack } from '@/lib/curriculum';
import type { Conversation, Doc, Msg, Prefs } from '@/lib/types';
import { exportImage, exportPdf } from '@/lib/export';
import {
  BookIcon,
  CheckIcon,
  ChevronIcon,
  ClipIcon,
  CopyIcon,
  Logo,
  MenuIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  SendIcon,
  SparkIcon,
  StopIcon,
  TrashIcon,
  XIcon,
} from './icons';

const CONVOS_KEY = 'rekoai.convos.v1';
const MAX_IMAGES = 4;
const MAX_EDGE = 1600;
const TARGET_CHARS = 700_000;

type PendingImage = { id: string; name: string; dataUrl: string; kb: number };

async function prepareImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const longEdge = Math.max(bitmap.width, bitmap.height) || 1;
  const scale = Math.min(1, MAX_EDGE / longEdge);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  if (typeof (bitmap as any).close === 'function') (bitmap as any).close();

  let quality = 0.86;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > TARGET_CHARS && quality > 0.45) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return dataUrl;
}
const PREFS_KEY = 'rekoai.prefs.v1';

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

function makeConversation(levelId: string, trackId: string | null, doc: Doc | null): Conversation {
  const now = Date.now();
  return {
    id: uid(),
    title: 'محادثة جديدة',
    levelId,
    trackId,
    doc,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

const FREE_CARDS = [
  { title: 'اشرحلي مفهوم', body: 'اشرحلي مفهوم الاشتقاق في الرياضيات بأبسط طريقة، ومعاه مثال محلول.', icon: 'book', mode: 'chat' },
  { title: 'حلّي مسألة', body: 'عندي مسألة مش عارف أحلها، عايز الحل خطوة بخطوة.', icon: 'spark', mode: 'chat' },
  { title: 'امتحنّي شفوي', body: 'امتحنّي شفوي على آخر درس خدته، واسألني سؤال ورا سؤال.', icon: 'check', mode: 'chat' },
  { title: 'خطة مراجعة', body: 'اعملي خطة مراجعة لمدة أسبوع على المنهج، يوم بيوم.', icon: 'chev', mode: 'plan' },
];

const DOC_CARDS = [
  { title: 'لخص المستند', body: 'لخصلي المستند اللي رفعته في نقط مرتبة.', icon: 'book', mode: 'summary' },
  { title: 'امتحنّي عليه', body: 'امتحنّي على المستند اللي رفعته بأسئلة اختيار من متعدد.', icon: 'check', mode: 'quiz' },
  { title: 'أهم المصطلحات', body: 'هاتلي أهم المصطلحات في المستند بتعريف قصير لكل واحد.', icon: 'spark', mode: 'chat' },
  { title: 'خطة مذاكرة', body: 'اعملي خطة مذاكرة للمستند على ٥ أيام.', icon: 'chev', mode: 'plan' },
];

const CODING_CARDS = [
  { title: 'اشرحلي كود', body: 'الصق الكود وأنا أشرحه سطر سطر وأقولك هو بيعمل إيه بالظبط.', icon: 'book', mode: 'code' },
  { title: 'صلّح الخطأ', body: 'الكود بيدي خطأ ومش عارف السبب — عايز السبب والتصليح.', icon: 'check', mode: 'code' },
  { title: 'اكتبلي دالة', body: 'اكتبلي دالة نظيفة بلغة بايثون أو JavaScript لطلب معين.', icon: 'spark', mode: 'code' },
  { title: 'راجع كودي', body: 'راجع الكود ده في النظافة والأداء والأمان وقولي إيه اللي يتحسن.', icon: 'chev', mode: 'code' },
];

const CHIPS_CODING = [
  { label: 'اشرحلي كود', mode: 'code', text: 'اشرحلي الكود ده سطر سطر.' },
  { label: 'صلّح الخطأ', mode: 'code', text: 'الكود ده فيه خطأ، عايز أعرف السبب والتصليح.' },
  { label: 'راجع كودي', mode: 'code', text: 'راجع الكود ده من ناحية النظافة والأداء والأمان.' },
];

const CHIPS_FREE = [
  { label: 'اشرحلي مفهوم', mode: 'chat', text: 'اشرحلي مفهوم صعب في منهجي بطريقة سهلة.' },
  { label: 'امتحنّي', mode: 'quiz', text: 'امتحنّي على اللي خدته.' },
  { label: 'خطة مراجعة', mode: 'plan', text: 'اعملي خطة مراجعة.' },
];

const CHIPS_DOC = [
  { label: 'لخص المستند', mode: 'summary', text: 'لخصلي المستند.' },
  { label: 'امتحنّي على المستند', mode: 'quiz', text: 'امتحنّي على المستند.' },
  { label: 'خطة مذاكرة', mode: 'plan', text: 'اعملي خطة مذاكرة للمستند.' },
];

type Mode = 'chat' | 'summary' | 'quiz' | 'plan' | 'code';

function dayGroup(ts: number): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return 'النهاردة';
  if (ts >= startOfToday - 86400000) return 'امبارح';
  if (ts >= startOfToday - 7 * 86400000) return 'آخر ٧ أيام';
  return 'أقدم';
}

export default function App() {
  const router = useRouter();
  const [convos, setConvos] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [prefs, setPrefs] = useState<Prefs>({ levelId: 'g3', trackId: null, mode: 'study' });
  const [ready, setReady] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [exporting, setExporting] = useState<string | null>(null);
  const [singleUseStored, setSingleUseStored] = useState<boolean | null>(null);
  const [notice, setNotice] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = useMemo(() => convos.find((c) => c.id === activeId) || null, [convos, activeId]);
  const level = getLevel(active?.levelId || prefs.levelId);
  const track = getTrack(active?.trackId ?? prefs.trackId);

  useEffect(() => {
    try {
      const rawConvos = localStorage.getItem(CONVOS_KEY);
      const rawPrefs = localStorage.getItem(PREFS_KEY);
      let loaded: Conversation[] = [];
      if (rawConvos) {
        const parsed = JSON.parse(rawConvos);
        if (Array.isArray(parsed)) {
          loaded = parsed.filter((c: any) => c && c.id && Array.isArray(c.messages));
        }
      }
      let loadedPrefs: Prefs = { levelId: 'g3', trackId: null };
      if (rawPrefs) {
        const p = JSON.parse(rawPrefs);
        if (p && typeof p.levelId === 'string') {
          loadedPrefs = {
            levelId: p.levelId,
            trackId: p.trackId ?? null,
            mode: p.mode === 'coding' ? 'coding' : 'study',
          };
        }
      }
      setPrefs(loadedPrefs);
      if (loaded.length) {
        setConvos(loaded);
        setActiveId(loaded[0].id);
      } else {
        const first = makeConversation(loadedPrefs.levelId, loadedPrefs.trackId, null);
        setConvos([first]);
        setActiveId(first.id);
      }
    } catch {
      const first = makeConversation('g3', null, null);
      setConvos([first]);
      setActiveId(first.id);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        const trimmed = convos.slice(0, 60).map((c) => ({
          ...c,
          messages: c.messages.map((m, i) => (m.images && i < c.messages.length - 6 ? { ...m, images: undefined } : m)),
        }));
        localStorage.setItem(CONVOS_KEY, JSON.stringify(trimmed));
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      } catch {
        setNotice('مساحة التخزين على الجهاز اتملت. امسح محادثة قديمة.');
      }
    }, 350);
  }, [convos, prefs, ready]);

  useEffect(() => {
    let alive = true;
    fetch('/api/status')
      .then((r) => r.json())
      .then((d) => {
        if (alive) setSingleUseStored(!!d?.singleUseStored);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const el = threadRef.current;
    if (!el || !stickRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [active?.messages, thinking]);

  const onScroll = useCallback(() => {
    const el = threadRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }, []);

  const patchConv = useCallback((id: string, patch: Partial<Conversation>) => {
    setConvos((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c)));
  }, []);

  const appendDelta = useCallback((convId: string, msgId: string, delta: string) => {
    setConvos((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              messages: c.messages.map((m) => (m.id === msgId ? { ...m, content: m.content + delta } : m)),
            }
          : c,
      ),
    );
  }, []);

  const ensureActive = useCallback((): Conversation => {
    if (active) return active;
    const created = makeConversation(prefs.levelId, prefs.trackId, null);
    setConvos((prev) => [created, ...prev]);
    setActiveId(created.id);
    return created;
  }, [active, prefs]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setThinking(false);
  }, []);

  const runTurn = useCallback(
    async (conv: Conversation, userText: string, mode: Mode, images: string[] = []) => {
      const userMsg: Msg = {
        id: uid(),
        role: 'user',
        content: userText,
        at: Date.now(),
        images: images.length ? images : undefined,
      };
      const botId = uid();
      const botMsg: Msg = { id: botId, role: 'assistant', content: '', at: Date.now() };

      const isFirst = conv.messages.length === 0;
      const title = isFirst ? userText.replace(/\s+/g, ' ').slice(0, 42) : conv.title;

      setConvos((prev) =>
        prev.map((c) =>
          c.id === conv.id ? { ...c, title, messages: [...c.messages, userMsg, botMsg], updatedAt: Date.now() } : c,
        ),
      );

      setStreaming(true);
      setThinking(true);
      setNotice('');
      stickRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;

      const history = [...conv.messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
        images: m.images,
      }));

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode,
            messages: history,
            levelId: conv.levelId,
            trackId: conv.trackId,
            docName: conv.doc?.name ?? null,
            docText: conv.doc?.text ?? null,
          }),
        });

        if (res.status === 401) {
          router.refresh();
          return;
        }
        if (!res.ok) {
          let detail = '';
          try {
            const raw = await res.text();
            const parsed = JSON.parse(raw);
            detail = parsed?.message || parsed?.error || raw.slice(0, 200);
          } catch {
            /* body was not json */
          }
          throw new Error(`السيرفر رجّع خطأ ${res.status}${detail ? ` — ${detail}` : ''}`);
        }
        if (!res.body) throw new Error('السيرفر رجّع رد فاضي');

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let gotText = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let nl = buffer.indexOf('\n');
          while (nl >= 0) {
            const raw = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            nl = buffer.indexOf('\n');
            if (!raw) continue;
            let evt: any;
            try {
              evt = JSON.parse(raw);
            } catch {
              continue;
            }
            if (typeof evt.t === 'string' && evt.t) {
              if (!gotText) {
                gotText = true;
                setThinking(false);
              }
              appendDelta(conv.id, botId, evt.t);
            } else if (typeof evt.e === 'string' && evt.e) {
              setThinking(false);
              setConvos((prev) =>
                prev.map((c) =>
                  c.id === conv.id
                    ? {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.id === botId ? { ...m, content: m.content || evt.e, error: true } : m,
                        ),
                      }
                    : c,
                ),
              );
            }
          }
        }
      } catch (err: any) {
        const aborted = err?.name === 'AbortError';
        setConvos((prev) =>
          prev.map((c) =>
            c.id === conv.id
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === botId
                      ? {
                          ...m,
                          content: m.content
                            ? `${m.content}\n\n_الرد اتوقف._`
                            : aborted
                              ? '_وقفت الرد._'
                              : err?.name === 'TypeError'
                                ? 'الطلب مش وصل للسيرفر (شبكة أو حجب). اتأكد من النت وجرّب تاني.'
                                : `مش قادر أكمل الرد: ${String(err?.message || err).slice(0, 220)}\n\n_لو المشكلة كررت، افتح /api/health وابعت صورة النتيجة._`,
                          error: !m.content,
                        }
                      : m,
                  ),
                }
              : c,
          ),
        );
      } finally {
        setStreaming(false);
        setThinking(false);
        abortRef.current = null;
      }
    },
    [appendDelta, router],
  );

  const send = useCallback(
    (text: string, mode: Mode = 'chat') => {
      const value = text.trim();
      const images = pending.map((p) => p.dataUrl);
      if ((!value && !images.length) || streaming) return;
      const conv = ensureActive();
      setDraft('');
      setPending([]);
      const effective: Mode = prefs.mode === 'coding' ? 'code' : mode;
      void runTurn(conv, value || 'اشرحلي اللي في الصورة دي.', effective, images);
    },
    [ensureActive, pending, prefs.mode, runTurn, streaming],
  );

  const regenerate = useCallback(() => {
    if (!active || streaming) return;
    const msgs = [...active.messages];
    while (msgs.length && msgs[msgs.length - 1].role === 'assistant') msgs.pop();
    const lastUser = msgs[msgs.length - 1];
    if (!lastUser || lastUser.role !== 'user') return;
    const trimmed: Conversation = { ...active, messages: msgs.slice(0, -1) };
    patchConv(active.id, { messages: msgs.slice(0, -1) });
    void runTurn(trimmed, lastUser.content, 'chat', lastUser.images || []);
  }, [active, patchConv, runTurn, streaming]);

  const newChat = useCallback(() => {
    const doc = active?.doc ?? convos.find((c) => c.doc)?.doc ?? null;
    const created = makeConversation(prefs.levelId, prefs.trackId, doc);
    setConvos((prev) => [created, ...prev]);
    setActiveId(created.id);
    setDrawer(false);
    setDraft('');
  }, [active, convos, prefs]);

  const deleteChat = useCallback(
    (id: string) => {
      if (typeof window !== 'undefined' && !window.confirm('تمسح المحادثة دي؟')) return;
      setConvos((prev) => {
        const rest = prev.filter((c) => c.id !== id);
        if (!rest.length) {
          const created = makeConversation(prefs.levelId, prefs.trackId, null);
          setActiveId(created.id);
          return [created];
        }
        if (id === activeId) setActiveId(rest[0].id);
        return rest;
      });
    },
    [activeId, prefs],
  );

  const saveRename = useCallback(
    (id: string) => {
      const value = renameValue.trim();
      if (value) patchConv(id, { title: value.slice(0, 60) });
      setRenaming(null);
    },
    [patchConv, renameValue],
  );

  const upload = useCallback(
    async (file: File) => {
      if (uploading || streaming) return;
      if (file.size > 4.5 * 1024 * 1024) {
        setNotice('الملف كبير على الرفع (الحد ٤ ميجا). جرّب ملف أصغر.');
        return;
      }
      setUploading(true);
      setNotice('');
      try {
        const body = new FormData();
        body.append('file', file);
        const res = await fetch('/api/extract', { method: 'POST', body });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          setNotice(data?.error || 'مش قدرت أقرأ الملف.');
          return;
        }
        const doc: Doc = { name: data.name, text: data.text, chars: data.chars };
        const conv = ensureActive();
        const note: Msg = {
          id: uid(),
          role: 'assistant',
          content: `تمام، قريت «${data.name}» (${Number(data.chars).toLocaleString('ar-EG')} حرف). اسألني فيه أو دوس «لخص المستند».`,
          at: Date.now(),
        };
        setConvos((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, doc, messages: [...c.messages, note], updatedAt: Date.now() } : c)),
        );
      } catch {
        setNotice('الرفع فشل. جرّب تاني.');
      } finally {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    },
    [ensureActive, streaming, uploading],
  );

  const doExport = useCallback(
    async (msgId: string, kind: 'pdf' | 'png') => {
      const el = document.getElementById(`md-${msgId}`);
      if (!el) return;
      setExporting(`${msgId}-${kind}`);
      setNotice('');
      try {
        const meta = {
          title: (active && active.title) || 'RekoAi',
          level: `${getLevel(active?.levelId || prefs.levelId).name}${track ? ` - ${track.name}` : ''}`,
          mode: prefs.mode === 'coding' ? 'وضع البرمجة' : 'وضع الدراسة',
        };
        if (kind === 'pdf') await exportPdf(el.innerHTML, meta);
        else await exportImage(el.innerHTML, meta);
      } catch (err: any) {
        setNotice(`التصدير مش شغال دلوقتي: ${String(err?.message || err).slice(0, 140)}`);
      } finally {
        setExporting(null);
      }
    },
    [active, prefs.levelId, prefs.mode, track],
  );

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (streaming) return;
      setNotice('');
      const images = files.filter((f) => f.type.startsWith('image/'));
      const docs = files.filter((f) => !f.type.startsWith('image/'));

      if (images.length) {
        const room = Math.max(0, MAX_IMAGES - pending.length);
        if (!room) {
          setNotice(`أقصى عدد صور في الرسالة ${MAX_IMAGES}. ابعت الرسالة الأول وبعدين ارفع تاني.`);
        } else {
          if (images.length > room) setNotice(`هنستخدم أول ${room} صور بس.`);
          const added: PendingImage[] = [];
          for (const file of images.slice(0, room)) {
            try {
              const dataUrl = await prepareImage(file);
              added.push({
                id: uid(),
                name: file.name || 'صورة',
                dataUrl,
                kb: Math.round((dataUrl.length * 0.75) / 1024),
              });
            } catch {
              setNotice('مش قادر أقرأ الصورة دي. لو من الآيفون وحفظتها HEIC، حوّلها JPG من الاستوديو أو صوّرها تاني بالكاميرا.');
            }
          }
          if (added.length) setPending((prev) => [...prev, ...added]);
        }
      }

      if (docs.length) {
        void upload(docs[0]);
      }
    },
    [pending.length, streaming, upload],
  );

  const copy = useCallback(async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setNotice('النسخ مش شغال على المتصفح ده.');
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/invite', { method: 'DELETE' });
    router.refresh();
  }, [router]);

  const messages = active?.messages ?? [];
  const coding = prefs.mode === 'coding';
  const cards = coding ? CODING_CARDS : active?.doc ? DOC_CARDS : FREE_CARDS;
  const chips = coding ? CHIPS_CODING : active?.doc ? CHIPS_DOC : CHIPS_FREE;

  const grouped = useMemo(() => {
    const buckets = new Map<string, Conversation[]>();
    for (const conv of [...convos].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const key = dayGroup(conv.updatedAt);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(conv);
    }
    return Array.from(buckets.entries());
  }, [convos]);

  const iconFor = (name: string) => {
    if (name === 'book') return <BookIcon width={18} height={18} />;
    if (name === 'check') return <CheckIcon width={18} height={18} />;
    if (name === 'spark') return <SparkIcon width={18} height={18} />;
    return <ChevronIcon width={18} height={18} />;
  };

  return (
    <div className={`shell ${drawer ? 'drawer-open' : ''}`}>
      <aside className={`sidebar ${drawer ? 'open' : ''}`}>
        <div className="side-top">
          <div className="side-brand">
            <Logo size={32} />
            <span className="wordmark small">
              Reko<span>Ai</span>
            </span>
          </div>
          <button className="icon-btn only-mobile" onClick={() => setDrawer(false)} aria-label="إغلاق">
            <XIcon />
          </button>
        </div>

        <button className="new-chat" onClick={newChat}>
          <PlusIcon width={18} height={18} />
          محادثة جديدة
        </button>

        <div className="side-list">
          {grouped.map(([label, items]) => (
            <div key={label} className="side-group">
              <span className="side-label">{label}</span>
              {items.map((conv) => (
                <div
                  key={conv.id}
                  className={`side-item ${conv.id === activeId ? 'active' : ''}`}
                  onClick={() => {
                    if (renaming === conv.id) return;
                    setActiveId(conv.id);
                    setDrawer(false);
                  }}
                >
                  {renaming === conv.id ? (
                    <input
                      className="rename-input"
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={() => saveRename(conv.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveRename(conv.id);
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                    />
                  ) : (
                    <span className="side-title">{conv.title}</span>
                  )}
                  {renaming === conv.id ? null : (
                    <span className="side-actions">
                      <button
                        className="mini-btn"
                        aria-label="إعادة تسمية"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenaming(conv.id);
                          setRenameValue(conv.title);
                        }}
                      >
                        <PencilIcon width={15} height={15} />
                      </button>
                      <button
                        className="mini-btn"
                        aria-label="حذف"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteChat(conv.id);
                        }}
                      >
                        <TrashIcon width={15} height={15} />
                      </button>
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="side-foot">
          <button className="level-chip" onClick={() => setSheet(true)}>
            <span className="level-dot" />
            <span className="level-text">
              {level.short}
              {track ? ` · ${track.name.replace('مسار ', '')}` : ''}
            </span>
            <ChevronIcon width={15} height={15} />
          </button>
          <p className="side-note">المحادثات محفوظة على الجهاز ده بس</p>
          {singleUseStored === false ? (
            <p className="side-note warn">الرموز مرة واحدة على السيرفر الشغال بس لحد ما يتضاف التخزين</p>
          ) : null}
          <button className="logout" onClick={logout}>
            خروج
          </button>
        </div>
      </aside>

      {drawer ? <button className="scrim" aria-label="إغلاق" onClick={() => setDrawer(false)} /> : null}

      <main className="main">
        <header className="topbar">
          <button className="icon-btn only-mobile" onClick={() => setDrawer(true)} aria-label="القائمة">
            <MenuIcon />
          </button>
          <div className="topbar-title">
            <span className="only-mobile brand-mini">
              <Logo size={26} />
            </span>
            <h1>{active && active.messages.length ? active.title : 'RekoAi'}</h1>
          </div>
          <button className="level-chip compact" onClick={() => setSheet(true)}>
            <span className="level-dot" />
            <span className="level-text">{level.short}</span>
          </button>
        </header>

        <div className="thread" ref={threadRef} onScroll={onScroll}>
          {messages.length === 0 ? (
            <div className="empty">
              <div className="empty-mark">
                <Logo size={58} />
              </div>
              <h2>
                أهلاً بيك في <span className="grad-text">RekoAi</span>
              </h2>
              <p className="empty-sub">
                {coding
                  ? 'وضع البرمجة: الصق كود أو اشرح مشكلة، وأنا أشرح وأصلّح وأكتب كود نظيف بلون.'
                  : `اسأل في أي حاجة في منهج ${level.name}${track ? ` - ${track.name}` : ''}، أو ارفع مذكرتك وأنا أشرحلك منها.`}
              </p>
              <div className="cards">
                {cards.map((card) => (
                  <button key={card.title} className="card" onClick={() => send(card.body, card.mode as Mode)}>
                    <span className="card-icon">{iconFor(card.icon)}</span>
                    <span className="card-title">{card.title}</span>
                    <span className="card-body">{card.body}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="msgs">
              {messages.map((msg, index) =>
                msg.role === 'user' ? (
                  <div key={msg.id} className="row user-row">
                    <div className="bubble user-bubble">
                      {msg.images && msg.images.length ? (
                        <div className={`bubble-thumbs ${msg.images.length > 1 ? 'multi' : ''}`}>
                          {msg.images.map((src, i) => (
                            <img key={`${msg.id}-${i}`} src={src} alt="" />
                          ))}
                        </div>
                      ) : null}
                      {msg.content ? <span className="bubble-text">{msg.content}</span> : null}
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="row bot-row">
                    <span className="avatar">
                      <Logo size={28} />
                    </span>
                    <div className="bot-body">
                      {msg.content ? (
                        <Markdown text={msg.content} id={`md-${msg.id}`} />
                      ) : thinking ? (
                        <div className="thinking">
                          <span className="thinking-name">RekoAi</span>
                          <span className="thinking-verb">يفكر</span>
                          <span className="dots">
                            <i />
                            <i />
                            <i />
                          </span>
                        </div>
                      ) : (
                        <div className="thinking">
                          <span className="thinking-verb">…</span>
                        </div>
                      )}

                      {msg.content && !streaming ? (
                        <div className="msg-actions">
                          <button className="mini-btn" onClick={() => copy(msg.content, msg.id)}>
                            {copied === msg.id ? <CheckIcon width={15} height={15} /> : <CopyIcon width={15} height={15} />}
                            {copied === msg.id ? 'اتنسخ' : 'نسخ'}
                          </button>
                          {index === messages.length - 1 ? (
                            <button className="mini-btn" onClick={regenerate}>
                              <RefreshIcon width={15} height={15} />
                              إعادة التوليد
                            </button>
                          ) : null}
                          <button
                            className="mini-btn"
                            onClick={() => doExport(msg.id, 'pdf')}
                            disabled={exporting === `${msg.id}-pdf`}
                          >
                            {exporting === `${msg.id}-pdf` ? 'بيجهز…' : 'PDF'}
                          </button>
                          <button
                            className="mini-btn"
                            onClick={() => doExport(msg.id, 'png')}
                            disabled={exporting === `${msg.id}-png`}
                          >
                            {exporting === `${msg.id}-png` ? 'بيجهز…' : 'صورة'}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </div>

        <div className="composer-wrap">
          {notice ? (
            <div className="notice">
              <span>{notice}</span>
              <button className="mini-btn" onClick={() => setNotice('')} aria-label="إغلاق">
                <XIcon width={14} height={14} />
              </button>
            </div>
          ) : null}

          {active?.doc ? (
            <div className="doc-pill">
              <BookIcon width={15} height={15} />
              <span className="doc-name">{active.doc.name}</span>
              <button
                className="mini-btn"
                aria-label="شيل المستند"
                onClick={() => patchConv(active.id, { doc: null })}
              >
                <XIcon width={14} height={14} />
              </button>
            </div>
          ) : null}

          <div className="mode-switch" role="tablist">
            <button
              type="button"
              className={coding ? '' : 'on'}
              onClick={() => setPrefs((p) => ({ ...p, mode: 'study' }))}
            >
              دراسة
            </button>
            <button
              type="button"
              className={coding ? 'on' : ''}
              onClick={() => setPrefs((p) => ({ ...p, mode: 'coding' }))}
            >
              برمجة
            </button>
          </div>

          {pending.length ? (
            <div className="pending-row">
              {pending.map((item) => (
                <div className="pending-thumb" key={item.id}>
                  <img src={item.dataUrl} alt={item.name} />
                  <button
                    type="button"
                    className="pending-x"
                    aria-label="شيل الصورة"
                    onClick={() => setPending((prev) => prev.filter((x) => x.id !== item.id))}
                  >
                    <XIcon width={12} height={12} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="chips">
            {chips.map((chip) => (
              <button
                key={chip.label}
                className="chip-btn"
                disabled={streaming}
                onClick={() => send(chip.text, chip.mode as Mode)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.pdf,.docx,.txt,.md,.csv,.json"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length) void handleFiles(files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="icon-btn attach"
              onClick={() => fileRef.current?.click()}
              disabled={uploading || streaming}
              aria-label="ارفع مستند"
            >
              {uploading ? <span className="spinner" /> : <ClipIcon />}
            </button>

            <textarea
              className="composer-input"
              value={draft}
              placeholder={uploading ? 'بيقرأ الملف…' : 'اكتب سؤالك… أو ارفع صورة من كتابك'}
              rows={1}
              onChange={(e) => {
                setDraft(e.target.value);
                const el = e.target as HTMLTextAreaElement;
                el.style.height = 'auto';
                el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send(draft);
                }
              }}
            />

            {streaming ? (
              <button type="button" className="send stop" onClick={stop} aria-label="وقف">
                <StopIcon />
              </button>
            ) : (
              <button
                type="submit"
                className="send"
                disabled={!draft.trim() && !pending.length}
                aria-label="إرسال"
              >
                <SendIcon />
              </button>
            )}
          </form>
          <p className="hint">RekoAi ممكن يغلط. راجع الإجابة المهمة مع كتابك.</p>
        </div>
      </main>

      <LevelSheet
        open={sheet}
        levelId={prefs.levelId}
        trackId={prefs.trackId}
        onClose={() => setSheet(false)}
        onSave={(nextLevel, nextTrack) => {
          setPrefs({ levelId: nextLevel, trackId: nextTrack });
          if (active) patchConv(active.id, { levelId: nextLevel, trackId: nextTrack });
        }}
      />
    </div>
  );
}
