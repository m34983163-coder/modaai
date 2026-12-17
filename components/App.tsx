'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Markdown from './Markdown';
import SupportCard from './SupportCard';
import { APP_VERSION, BUILD_DATE } from '@/lib/version';
import PreviewModal from './PreviewModal';
import type { CodeFile } from '@/lib/codefiles';
import LevelSheet from './LevelSheet';
import Home from './Home';
import { LEVELS, TRACKS, getLevel, getTrack } from '@/lib/curriculum';
import { PREFS_KEY, readProfile, writeProfile, type Profile } from '@/lib/profile';
import type { Conversation, Doc, Msg, Prefs } from '@/lib/types';
import { exportImage, exportPdf } from '@/lib/export';
import {
  ArrowIcon,
  BookIcon,
  ChatIcon,
  CheckIcon,
  ChevronIcon,
  ClipIcon,
  CopyIcon,
  CrownIcon,
  DocIcon,
  GearIcon,
  HomeIcon,
  LockIcon,
  Logo,
  MenuIcon,
  OpenBookIcon,
  PencilIcon,
  PlaneIcon,
  PlusIcon,
  RefreshIcon,
  SparkIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
  XIcon,
} from './icons';

const CONVOS_KEY = 'rekoai.convos.v1';
const JOBS_KEY = 'rekoai.jobs.v1';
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

const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Answers are written on the server, so the browser only needs the job id to
 * find one again. That id is kept outside the conversations snapshot so it is
 * written the moment a message is sent, before anything else can be lost.
 */
type JobRecord = { convId: string; msgId: string; jobId: string; at: number };

function readJobs(): JobRecord[] {
  try {
    const raw = localStorage.getItem(JOBS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r: any) => r && typeof r.jobId === 'string' && typeof r.msgId === 'string' && typeof r.convId === 'string',
    );
  } catch {
    return [];
  }
}

function writeJobs(list: JobRecord[]) {
  try {
    localStorage.setItem(JOBS_KEY, JSON.stringify(list.slice(-6)));
  } catch {
    /* storage full: the answer is still on the server */
  }
}

function rememberJob(rec: JobRecord) {
  writeJobs([...readJobs().filter((r) => r.jobId !== rec.jobId), rec]);
}

function forgetJob(jobId: string) {
  writeJobs(readJobs().filter((r) => r.jobId !== jobId));
}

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

/** The app is four screens behind one bottom bar, plus the open chat itself. */
type Tab = 'home' | 'chats' | 'library' | 'settings' | 'chat';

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

  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [exporting, setExporting] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ files: CodeFile[]; name: string } | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [unlockChecked, setUnlockChecked] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [gatePass, setGatePass] = useState('');
  const [gateError, setGateError] = useState('');
  const [gateBusy, setGateBusy] = useState(false);
  const [singleUseStored, setSingleUseStored] = useState<boolean | null>(null);
  const [notice, setNoticeText] = useState('');
  const [noticeOk, setNoticeOk] = useState(false);
  /** Same call shape as a state setter, plus an optional success tone. */
  const setNotice = useCallback((text: string, tone: 'warn' | 'ok' = 'warn') => {
    setNoticeText(text);
    setNoticeOk(tone === 'ok');
  }, []);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  /** Name, age and school year from signup; kept on this device only. */
  const [profile, setProfile] = useState<Profile | null>(null);
  const [edit, setEdit] = useState({ name: '', age: '', levelId: '', trackId: '' });
  const [profMsg, setProfMsg] = useState('');

  const cursorsRef = useRef<Map<string, number>>(new Map());
  const pollsRef = useRef<Set<string>>(new Set());
  const stopRef = useRef<Map<string, number>>(new Map());
  const mountedRef = useRef(true);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = useMemo(() => convos.find((c) => c.id === activeId) || null, [convos, activeId]);
  /** True while the open conversation has an answer being written on the server. */
  const busy = !!active?.pending;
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
    setProfile(readProfile());
  }, []);

  // The settings form starts from what signup saved, falling back to the level
  // the app is actually using.
  useEffect(() => {
    if (!profile) return;
    setEdit({
      name: profile.name || '',
      age: profile.age ? String(profile.age) : '',
      levelId: profile.levelId || prefs.levelId,
      trackId: profile.trackId || prefs.trackId || '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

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

  // Back from a closed tab, a locked phone or a reload: pick up any answer the
  // server is still writing (or already finished) instead of losing it.
  useEffect(() => {
    if (!ready) return;
    const recs = readJobs();
    if (!recs.length) return;
    const fresh = recs.filter((r) => Date.now() - r.at < 2 * 60 * 60 * 1000);
    writeJobs(fresh);

    const known = new Set(convos.map((c) => c.id));
    const usable = fresh.filter((r) => known.has(r.convId));

    if (usable.length) {
      setConvos((prev) =>
        prev.map((c) => {
          const rec = usable.find((r) => r.convId === c.id);
          if (!rec) return c;
          const hasMsg = c.messages.some((m) => m.id === rec.msgId);
          return {
            ...c,
            pending: { jobId: rec.jobId, msgId: rec.msgId, at: rec.at },
            messages: hasMsg
              ? c.messages.map((m) => (m.id === rec.msgId ? { ...m, content: '' } : m))
              : [...c.messages, { id: rec.msgId, role: 'assistant' as const, content: '', at: rec.at }],
          };
        }),
      );
      for (const rec of usable) {
        cursorsRef.current.set(rec.jobId, 0);
        void pollJob(rec.convId, rec.jobId, rec.msgId);
      }
    }
    for (const rec of fresh) {
      if (!usable.includes(rec)) forgetJob(rec.jobId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
  }, [active?.messages, busy]);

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

  const appendToMessage = useCallback((convId: string, msgId: string, delta: string) => {
    if (!delta) return;
    setConvos((prev) =>
      prev.map((c) =>
        c.id === convId
          ? { ...c, messages: c.messages.map((m) => (m.id === msgId ? { ...m, content: m.content + delta } : m)) }
          : c,
      ),
    );
  }, []);

  const settleJob = useCallback(
    (convId: string, msgId: string, opts: { error?: string | null; partial?: boolean; empty?: string } = {}) => {
      setConvos((prev) =>
        prev.map((c) => {
          if (c.id !== convId) return c;
          return {
            ...c,
            pending: c.pending && c.pending.msgId === msgId ? null : c.pending,
            messages: c.messages.map((m) => {
              if (m.id !== msgId) return m;
              if (opts.error) {
                const had = !!m.content;
                return {
                  ...m,
                  content: had ? `${m.content}\n\n_الرد اتوقف: ${opts.error}_` : opts.error,
                  error: !had,
                };
              }
              return { ...m, partial: !!opts.partial, content: m.content || opts.empty || '' };
            }),
            updatedAt: Date.now(),
          };
        }),
      );
    },
    [],
  );

  /**
   * Follows one background answer. Everything it needs is on the server, so
   * this loop is also what runs after a reload, a locked phone or a dropped
   * connection: it asks for the chunks written since the last cursor.
   */
  const pollJob = useCallback(
    async (convId: string, jobId: string, msgId: string) => {
      if (pollsRef.current.has(jobId)) return;
      pollsRef.current.add(jobId);
      let cursor = cursorsRef.current.get(jobId) ?? 0;
      let lastProgress = Date.now();
      let serverAt = Date.now();
      let failures = 0;

      try {
        while (mountedRef.current) {
          const stopAt = stopRef.current.get(jobId);
          if (stopAt && Date.now() - stopAt > 9000) {
            settleJob(convId, msgId, { empty: 'الرد اتوقف.' });
            forgetJob(jobId);
            return;
          }

          let res: Response | null = null;
          try {
            res = await fetch(`/api/job?id=${encodeURIComponent(jobId)}&cursor=${cursor}`, { cache: 'no-store' });
          } catch {
            res = null;
          }

          if (!res) {
            failures += 1;
            if (failures > 40) {
              settleJob(convId, msgId, { error: 'النت قطع والرد مش راجع. جرّب تسأل تاني.' });
              forgetJob(jobId);
              return;
            }
            await sleep(1500);
            continue;
          }
          failures = 0;

          if (res.status === 401) {
            router.refresh();
            return;
          }
          if (res.status === 404) {
            settleJob(convId, msgId, { error: 'الرد مش موجود على السيرفر دلوقتي. جرّب تسأل تاني.' });
            forgetJob(jobId);
            return;
          }

          const data: any = await res.json().catch(() => null);
          if (!data) {
            await sleep(900);
            continue;
          }

          const chunks: string[] = Array.isArray(data.chunks) ? data.chunks : [];
          if (chunks.length) {
            cursor = Number(data.cursor) || cursor;
            cursorsRef.current.set(jobId, cursor);
            appendToMessage(convId, msgId, chunks.join(''));
            lastProgress = Date.now();
          }
          if (typeof data.at === 'number' && data.at > serverAt) serverAt = data.at;

          if (data.status === 'done') {
            settleJob(convId, msgId, {
              partial: !!data.partial,
              empty: stopRef.current.has(jobId) ? 'الرد اتوقف.' : 'مفيش رد وصل. جرّب تسأل تاني.',
            });
            forgetJob(jobId);
            return;
          }
          if (data.status === 'error') {
            settleJob(convId, msgId, { error: String(data.error || 'حصلت مشكلة في الرد.') });
            forgetJob(jobId);
            return;
          }

          // The server refreshes its heartbeat while it works; if that stops,
          // the instance running the answer is gone.
          if (Date.now() - serverAt > 45000) {
            settleJob(convId, msgId, { error: 'الرد اتقطع قبل ما يخلص. جرّب تسأل تاني.' });
            forgetJob(jobId);
            return;
          }
          if (Date.now() - lastProgress > 240000) {
            settleJob(convId, msgId, { error: 'الرد خد وقت طويل جدًا. جرّب تسأل تاني.' });
            forgetJob(jobId);
            return;
          }

          await sleep(550);
        }
      } finally {
        pollsRef.current.delete(jobId);
        stopRef.current.delete(jobId);
      }
    },
    [appendToMessage, router, settleJob],
  );

  const startJob = useCallback(
    async (convId: string, botId: string, body: Record<string, unknown>) => {
      let res: Response;
      try {
        res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        settleJob(convId, botId, { error: 'الطلب مش وصل للسيرفر (شبكة أو حجب). اتأكد من النت وجرّب تاني.' });
        return;
      }

      if (res.status === 401) {
        router.refresh();
        return;
      }

      if (res.status === 403) {
        const blocked: any = await res.json().catch(() => null);
        if (blocked?.error === 'locked') {
          setUnlocked(false);
          setPrefs((p) => ({ ...p, mode: 'study' }));
          setGatePass('');
          setGateError('');
          setGateOpen(true);
          settleJob(convId, botId, { error: 'وضع البرمجة مقفول. افتحه بكود التفعيل الأول.' });
          return;
        }
      }

      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.jobId) {
        const detail = data?.message || data?.error || `السيرفر رجّع خطأ ${res.status}`;
        settleJob(convId, botId, { error: String(detail).slice(0, 220) });
        return;
      }

      const jobId = String(data.jobId);
      cursorsRef.current.set(jobId, 0);
      rememberJob({ convId, msgId: botId, jobId, at: Date.now() });
      setConvos((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, pending: { jobId, msgId: botId, at: Date.now() } } : c)),
      );
      void pollJob(convId, jobId, botId);
    },
    [pollJob, router, settleJob],
  );

  const stop = useCallback(() => {
    const job = active?.pending;
    if (!job) return;
    stopRef.current.set(job.jobId, Date.now());
    void fetch(`/api/job?id=${encodeURIComponent(job.jobId)}`, { method: 'POST' }).catch(() => {});
  }, [active]);

  const send = useCallback(
    (text: string, mode: Mode = 'chat') => {
      const value = text.trim();
      const images = pending.map((p) => p.dataUrl);
      if ((!value && !images.length) || busy) return;

      setTab('chat');
      const conv = ensureActive();
      const userMsg: Msg = {
        id: uid(),
        role: 'user',
        content: value || 'اشرحلي اللي في الصورة دي.',
        at: Date.now(),
        images: images.length ? images : undefined,
      };
      const botId = uid();
      const botMsg: Msg = { id: botId, role: 'assistant', content: '', at: Date.now() };

      const isFirst = conv.messages.length === 0;
      const title = isFirst ? userMsg.content.replace(/\s+/g, ' ').slice(0, 42) : conv.title;

      setDraft('');
      setPending([]);
      setNotice('');
      stickRef.current = true;
      setConvos((prev) =>
        prev.map((c) =>
          c.id === conv.id ? { ...c, title, messages: [...c.messages, userMsg, botMsg], updatedAt: Date.now() } : c,
        ),
      );

      const effective: Mode = prefs.mode === 'coding' ? 'code' : mode;
      const history = [...conv.messages, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
        images: m.images,
      }));

      void startJob(conv.id, botId, {
        mode: effective,
        messages: history,
        levelId: conv.levelId,
        trackId: conv.trackId,
        docName: conv.doc?.name ?? null,
        docText: conv.doc?.text ?? null,
      });
    },
    [busy, ensureActive, pending, prefs.mode, startJob],
  );

  const regenerate = useCallback(() => {
    if (!active || active.pending) return;
    const msgs = [...active.messages];
    while (msgs.length && msgs[msgs.length - 1].role === 'assistant') msgs.pop();
    const lastUser = msgs[msgs.length - 1];
    if (!lastUser || lastUser.role !== 'user') return;

    const botId = uid();
    const botMsg: Msg = { id: botId, role: 'assistant', content: '', at: Date.now() };
    const kept = msgs.slice(0, -1);
    stickRef.current = true;
    setConvos((prev) =>
      prev.map((c) =>
        c.id === active.id ? { ...c, messages: [...kept, lastUser, botMsg], updatedAt: Date.now() } : c,
      ),
    );

    void startJob(active.id, botId, {
      mode: prefs.mode === 'coding' ? 'code' : 'chat',
      messages: [...kept, lastUser].map((m) => ({ role: m.role, content: m.content, images: m.images })),
      levelId: active.levelId,
      trackId: active.trackId,
      docName: active.doc?.name ?? null,
      docText: active.doc?.text ?? null,
    });
  }, [active, prefs.mode, startJob]);

  const continueAnswer = useCallback(() => {
    send('كمّل الرد من حيث ما وقفت بالظبط، من غير ما تعيد أي حاجة اتقالت ومن غير مقدمة.');
  }, [send]);

  const newChat = useCallback(() => {
    const doc = active?.doc ?? convos.find((c) => c.doc)?.doc ?? null;
    const created = makeConversation(prefs.levelId, prefs.trackId, doc);
    setConvos((prev) => [created, ...prev]);
    setActiveId(created.id);
    setDrawer(false);
    setDraft('');
    setTab('chat');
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
      if (uploading || busy) return;
      if (file.size > 4.5 * 1024 * 1024) {
        setNotice('الملف كبير على الرفع (الحد ٤ ميجا). جرّب ملف أصغر.');
        setTab('chat');
        return;
      }
      // The progress and any error show above the composer, so go there first.
      setTab('chat');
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
        setTab('chat');
      } catch {
        setNotice('الرفع فشل. جرّب تاني.');
      } finally {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    },
    [busy, ensureActive, uploading],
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
      if (busy) return;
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
    [busy, pending.length, upload],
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

  // Coding mode lives behind a password the server checks; ask the server
  // whether this browser still holds the unlock cookie.
  useEffect(() => {
    let alive = true;
    fetch('/api/unlock', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (alive) setUnlocked(!!data?.unlocked);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setUnlockChecked(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Saved prefs can say "coding" while the cookie has expired: fall back.
  useEffect(() => {
    if (unlockChecked && !unlocked && prefs.mode === 'coding') {
      setPrefs((p) => ({ ...p, mode: 'study' }));
    }
  }, [unlockChecked, unlocked, prefs.mode]);

  const unlockCoding = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (gateBusy) return;
      const pass = gatePass.trim();
      if (!pass) {
        setGateError('اكتب كود التفعيل الأول.');
        return;
      }
      setGateBusy(true);
      setGateError('');
      try {
        const res = await fetch('/api/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: pass }),
        });
        const data: any = await res.json().catch(() => null);
        if (res.ok && data?.ok) {
          setUnlocked(true);
          setGateOpen(false);
          setGatePass('');
          setPrefs((p) => ({ ...p, mode: 'coding' }));
          setTab('chat');
          setNotice('اتفتح وضع البرمجة.', 'ok');
        } else {
          setGateError(String(data?.message || 'الكود مش صح. جرّب تاني.'));
        }
      } catch {
        setGateError('مش عارف أوصل للسيرفر. جرّب تاني.');
      } finally {
        setGateBusy(false);
      }
    },
    [gateBusy, gatePass],
  );

  const lockCoding = useCallback(async () => {
    await fetch('/api/unlock', { method: 'DELETE' }).catch(() => {});
    setUnlocked(false);
    setPrefs((p) => ({ ...p, mode: 'study' }));
    setNotice('اتقفل وضع البرمجة. هتحتاج كود التفعيل تاني.', 'ok');
  }, []);

  const openConvo = useCallback((id: string) => {
    setActiveId(id);
    setDrawer(false);
    setTab('chat');
  }, []);

  /** Home's premium banner and the settings card both land here. */
  const openPremium = useCallback(() => {
    if (unlocked) {
      setPrefs((p) => ({ ...p, mode: 'coding' }));
      setTab('chat');
      return;
    }
    setGatePass('');
    setGateError('');
    setGateOpen(true);
  }, [unlocked]);

  /** Every document uploaded on this device, newest first, for the library. */
  const docs = useMemo(() => {
    const map = new Map<string, { name: string; chars: number; convId: string; title: string; at: number }>();
    for (const conv of [...convos].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const doc = conv.doc;
      if (!doc || map.has(doc.name)) continue;
      map.set(doc.name, {
        name: doc.name,
        chars: doc.chars,
        convId: conv.id,
        title: conv.title,
        at: conv.updatedAt,
      });
    }
    return Array.from(map.values());
  }, [convos]);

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

  /** Saves name, age and school year from the settings card. */
  const saveProfile = useCallback(() => {
    const name = edit.name.trim().replace(/\s+/g, ' ');
    const age = Number(edit.age);
    const lvl = getLevel(edit.levelId || prefs.levelId);
    if (name.length < 2) {
      setProfMsg('اكتب اسمك الأول.');
      return;
    }
    if (!Number.isFinite(age) || Math.round(age) !== age || age < 10 || age > 45) {
      setProfMsg('اكتب سنك بالأرقام، بين ١٠ و٤٥.');
      return;
    }
    if (lvl.needsTrack && !edit.trackId) {
      setProfMsg('اختار المسار بتاعك.');
      return;
    }
    const trackId = lvl.needsTrack ? edit.trackId : null;
    setProfile(writeProfile({ name, age, levelId: lvl.id, trackId }));
    setPrefs((p) => ({ ...p, levelId: lvl.id, trackId }));
    if (active) patchConv(active.id, { levelId: lvl.id, trackId });
    setProfMsg('اتحفظت بياناتك.');
  }, [active, edit, patchConv, prefs.levelId]);

  /** One conversation row: the drawer and the المحادثات screen share it. */
  const convoRow = (conv: Conversation) => (
    <div
      key={conv.id}
      className={`side-item ${conv.id === activeId ? 'active' : ''}`}
      onClick={() => {
        if (renaming === conv.id) return;
        openConvo(conv.id);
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
  );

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
              {items.map(convoRow)}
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
          <SupportCard compact />
          <p className="app-version" title="لو الأرقام دي مختلفة عن اللي في التقرير، الصفحة عندك نسخة قديمة">
            الإصدار <span className="ver-num">{APP_VERSION} · {BUILD_DATE}</span>
          </p>
          <button className="logout" onClick={logout}>
            خروج
          </button>
        </div>
      </aside>

      {drawer ? <button className="scrim" aria-label="إغلاق" onClick={() => setDrawer(false)} /> : null}

      <main className="main">
        <div className={`chat-view ${tab === 'chat' ? '' : 'is-hidden'}`}>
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
              <div className="empty-aura" aria-hidden="true" />
              <div className="empty-mark">
                <Logo size={64} />
              </div>
              <h2>
                {profile?.name ? `أهلاً يا ${profile.name} في ` : 'أهلاً بيك في '}
                <span className="grad-text">RekoAi</span>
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
                    <span className="card-text">
                      <span className="card-title">{card.title}</span>
                      <span className="card-body">{card.body}</span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="empty-foot">الرد بيكمل لو خرجت من الموقع ورجعت تاني، وتلاقيه مستنيك زي ما هو.</p>
            </div>
          ) : (
            <div className="msgs">
              {messages.map((msg, index) => {
                const working = !!active?.pending && active.pending.msgId === msg.id;
                const last = index === messages.length - 1;
                if (msg.role === 'user') {
                  return (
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
                  );
                }
                return (
                  <div key={msg.id} className="row bot-row">
                    <span className="avatar">
                      <Logo size={30} />
                    </span>
                    <div className="bot-body">
                      {msg.content ? (
                        <Markdown
                          text={msg.content}
                          id={`md-${msg.id}`}
                          live={working && last}
                          onPreview={(files, name) => setPreview({ files, name })}
                        />
                      ) : (
                        <div className="thinking">
                          <span className="thinking-name">RekoAi</span>
                          <span className="thinking-verb">{working ? 'بيكتب' : '…'}</span>
                          <span className="dots">
                            <i />
                            <i />
                            <i />
                          </span>
                        </div>
                      )}

                      {working && msg.content ? (
                        <div className="streaming-foot">
                          <span className="dots">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span>بيكتب… كمّل عادي، الرد مش هيقف لو قفلت الصفحة.</span>
                        </div>
                      ) : null}

                      {msg.content && !working ? (
                        <div className="msg-actions">
                          <button className="mini-btn" onClick={() => copy(msg.content, msg.id)}>
                            {copied === msg.id ? <CheckIcon width={15} height={15} /> : <CopyIcon width={15} height={15} />}
                            {copied === msg.id ? 'اتنسخ' : 'نسخ'}
                          </button>
                          {last ? (
                            <button className="mini-btn" onClick={regenerate}>
                              <RefreshIcon width={15} height={15} />
                              إعادة التوليد
                            </button>
                          ) : null}
                          {msg.partial && last ? (
                            <button className="mini-btn accent" onClick={continueAnswer}>
                              كمّل الرد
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
                );
              })}
            </div>
          )}
        </div>

        <div className="composer-wrap">
          {notice ? (
            <div className={`notice ${noticeOk ? 'ok' : ''}`}>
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
              className={`premium-tab ${coding ? 'on' : ''} ${unlocked ? 'is-unlocked' : ''}`}
              onClick={openPremium}
            >
              <CrownIcon width={13} height={13} />
              برمجة
              <span className="premium-badge">{unlocked ? 'مفتوح' : 'بريميوم'}</span>
            </button>
            {coding && unlocked ? (
              <button type="button" className="lock-pill" onClick={lockCoding}>
                <LockIcon width={12} height={12} />
                اقفل
              </button>
            ) : null}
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
                disabled={busy}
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
              disabled={uploading || busy}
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

            {busy ? (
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
                <PlaneIcon />
              </button>
            )}
          </form>
          <p className="hint">RekoAi ممكن يغلط. راجع الإجابة المهمة مع كتابك.</p>
        </div>
        </div>

        {tab === 'home' ? (
          <Home
            name={profile?.name || ''}
            levelName={level.name}
            trackName={track?.name ?? null}
            convos={convos}
            unlocked={unlocked}
            codingActive={coding}
            onAsk={(text) => send(text, 'chat')}
            onCard={(mode, text) => send(text, mode as Mode)}
            onUpload={() => fileRef.current?.click()}
            onOpenConvo={openConvo}
            onSeeAll={() => setTab('chats')}
            onSettings={() => setTab('settings')}
            onPremium={openPremium}
            onLock={lockCoding}
          />
        ) : null}

        {tab === 'chats' ? (
          <section className="view">
            <header className="view-head">
              <h1>المحادثات</h1>
              <button className="view-btn" onClick={newChat}>
                <PlusIcon width={16} height={16} />
                جديدة
              </button>
            </header>
            <div className="view-body">
              {grouped.map(([label, items]) => (
                <div key={label} className="side-group">
                  <span className="side-label">{label}</span>
                  {items.map(convoRow)}
                </div>
              ))}
              {!convos.length ? <p className="view-note">لسه مفيش محادثات.</p> : null}
            </div>
          </section>
        ) : null}

        {tab === 'library' ? (
          <section className="view">
            <header className="view-head">
              <h1>المكتبة</h1>
              <button className="view-btn" onClick={() => fileRef.current?.click()} disabled={uploading}>
                <UploadIcon width={16} height={16} />
                ارفع ملف
              </button>
            </header>
            <div className="view-body">
              {docs.length ? (
                <>
                  <p className="view-note">المذكرات اللي رفعتها. اضغط على أي واحدة تكمّل عليها.</p>
                  {docs.map((doc) => (
                    <button key={doc.name} className="lib-item" onClick={() => openConvo(doc.convId)}>
                      <span className="lib-icon" aria-hidden="true">
                        <DocIcon width={18} height={18} />
                      </span>
                      <span className="lib-text">
                        <span className="lib-name">{doc.name}</span>
                        <span className="lib-sub">
                          {Number(doc.chars).toLocaleString('ar-EG')} حرف · {doc.title}
                        </span>
                      </span>
                      <ArrowIcon width={15} height={15} />
                    </button>
                  ))}
                </>
              ) : (
                <div className="view-empty">
                  <span className="view-empty-icon" aria-hidden="true">
                    <OpenBookIcon width={26} height={26} />
                  </span>
                  <p className="view-empty-title">المكتبة فاضية</p>
                  <p className="view-empty-sub">
                    ارفع مذكرة PDF أو صورة أو ملف Word، وأنا ألخصها وأمتحنك فيها.
                  </p>
                  <button className="btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? 'بيقرأ الملف…' : 'ارفع مذكرة'}
                  </button>
                </div>
              )}
            </div>
          </section>
        ) : null}

        {tab === 'settings' ? (
          <section className="view">
            <header className="view-head">
              <h1>الإعدادات</h1>
            </header>
            <div className="view-body">
              <div className="set-card plain">
                <div className="set-card-head">بياناتك</div>
                <p className="set-card-sub">الاسم والسن والسنة الدراسية اللي كتبتهم في التسجيل. السنة الدراسية هي اللي بتظبط المنهج.</p>
                <div className="data-grid">
                  <label className="data-field">
                    <span>الاسم</span>
                    <input
                      className="data-input"
                      value={edit.name}
                      onChange={(e) => {
                        setEdit((v) => ({ ...v, name: e.target.value }));
                        if (profMsg) setProfMsg('');
                      }}
                      autoCapitalize="words"
                      autoCorrect="off"
                      spellCheck={false}
                    />
                  </label>
                  <label className="data-field age">
                    <span>السن</span>
                    <input
                      className="data-input"
                      value={edit.age}
                      inputMode="numeric"
                      dir="ltr"
                      onChange={(e) => {
                        setEdit((v) => ({ ...v, age: e.target.value.replace(/[^\d]/g, '').slice(0, 2) }));
                        if (profMsg) setProfMsg('');
                      }}
                    />
                  </label>
                </div>
                <label className="data-field">
                  <span>السنة الدراسية</span>
                  <select
                    className="data-input"
                    value={edit.levelId}
                    onChange={(e) => {
                      setEdit((v) => ({ ...v, levelId: e.target.value, trackId: '' }));
                      if (profMsg) setProfMsg('');
                    }}
                  >
                    {LEVELS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                {getLevel(edit.levelId || prefs.levelId).needsTrack ? (
                  <label className="data-field">
                    <span>المسار</span>
                    <select
                      className="data-input"
                      value={edit.trackId}
                      onChange={(e) => {
                        setEdit((v) => ({ ...v, trackId: e.target.value }));
                        if (profMsg) setProfMsg('');
                      }}
                    >
                      <option value="">اختار مسارك</option>
                      {TRACKS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {profMsg ? <p className="data-msg">{profMsg}</p> : null}
                <div className="set-card-actions">
                  <button className="set-btn" onClick={saveProfile}>
                    حفظ بياناتي
                  </button>
                </div>
              </div>

              <button className="set-row" onClick={() => setSheet(true)}>
                <span className="set-icon" aria-hidden="true">
                  <BookIcon width={18} height={18} />
                </span>
                <span className="set-text">
                  <span className="set-title">المرحلة والمسار</span>
                  <span className="set-sub">
                    {level.name}
                    {track ? ` · ${track.name}` : ''}
                  </span>
                </span>
                <ChevronIcon width={16} height={16} />
              </button>

              <div className={`set-card ${unlocked ? 'is-open' : ''}`}>
                <div className="set-card-head">
                  <CrownIcon width={17} height={17} />
                  <span>وضع البرمجة</span>
                  <span className="set-badge">{unlocked ? 'مفتوح' : 'بريميوم'}</span>
                </div>
                <p className="set-card-sub">
                  {unlocked
                    ? 'مفتوح على الجهاز ده بكود التفعيل. القفل بيقفل لوحده بعد ١٢ ساعة.'
                    : 'مساعد برمجي كامل: يشرح كودك ويصلّحه ويكتب ملفات جاهزة للتنزيل والمعاينة. بيتفتح بكود التفعيل.'}
                </p>
                <div className="set-card-actions">
                  {unlocked ? (
                    <>
                      <button className="set-btn ghost" onClick={lockCoding}>
                        اقفل الوضع
                      </button>
                      <button className="set-btn" onClick={openPremium}>
                        ادخل وضع البرمجة
                      </button>
                    </>
                  ) : (
                    <button className="set-btn" onClick={openPremium}>
                      افتح بالكود
                    </button>
                  )}
                </div>
              </div>

              <SupportCard />

              <p className="set-version">
                الإصدار <span className="ver-num">{APP_VERSION} · {BUILD_DATE}</span>
              </p>
              <p className="set-note">
                الدخول برمز دعوة بس، والمحادثات بتتحفظ على الجهاز ده. لو الرمز ضاع اطلبه من صاحب الدعوة.
              </p>
              <button className="logout" onClick={logout}>
                خروج
              </button>
            </div>
          </section>
        ) : null}

        <nav className="tabbar" aria-label="التنقل">
          <button className={`tab ${tab === 'home' ? 'on' : ''}`} onClick={() => setTab('home')}>
            <HomeIcon width={20} height={20} />
            <span>الرئيسية</span>
          </button>
          <button className={`tab ${tab === 'library' ? 'on' : ''}`} onClick={() => setTab('library')}>
            <OpenBookIcon width={20} height={20} />
            <span>المكتبة</span>
          </button>
          <button className={`tab ${tab === 'chats' ? 'on' : ''}`} onClick={() => setTab('chats')}>
            <ChatIcon width={20} height={20} />
            <span>المحادثات</span>
          </button>
          <button className={`tab ${tab === 'settings' ? 'on' : ''}`} onClick={() => setTab('settings')}>
            <GearIcon width={20} height={20} />
            <span>الإعدادات</span>
          </button>
        </nav>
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

      {preview ? (
        <PreviewModal
          files={preview.files}
          startName={preview.name}
          onClose={() => setPreview(null)}
        />
      ) : null}

      {gateOpen ? (
        <div className="gate" role="dialog" aria-modal="true" aria-label="فتح وضع البرمجة">
          <form className="gate-card" onSubmit={unlockCoding}>
            <span className="gate-crown" aria-hidden="true">
              <CrownIcon width={26} height={26} />
            </span>
            <span className="gate-badge">بريميوم</span>
            <h3 className="gate-title">وضع البرمجة</h3>
            <p className="gate-sub">
              مساعد برمجي كامل: يشرح كودك سطر سطر، يصلّح الأخطاء، ويكتب ملفات جاهزة للتنزيل والمعاينة.
            </p>
            <ul className="gate-list">
              <li>اكتب كود التفعيل عشان تفتح الوضع على الجهاز ده.</li>
              <li>الفتح بيفضل ١٢ ساعة، وبعدها هيتقفل لوحده.</li>
              <li>مش معاك كود؟ اطلبه من صاحب الدعوة.</li>
            </ul>
            <input
              className="gate-input"
              type="password"
              value={gatePass}
              onChange={(e) => {
                setGatePass(e.target.value);
                if (gateError) setGateError('');
              }}
              placeholder="كود التفعيل"
              dir="ltr"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              disabled={gateBusy}
            />
            {gateError ? <p className="gate-error">{gateError}</p> : null}
            <div className="gate-actions">
              <button type="button" className="mini-btn" onClick={() => setGateOpen(false)} disabled={gateBusy}>
                إلغاء
              </button>
              <button type="submit" className="gate-btn" disabled={gateBusy}>
                {gateBusy ? 'بيتحقق…' : 'افتح الوضع'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
