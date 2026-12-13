"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "../components/Markdown";
import PlanCard from "../components/PlanCard";
import QuizCard from "../components/QuizCard";
import {
  CalendarIcon,
  ChevronIcon,
  CloseIcon,
  CopyIcon,
  DocIcon,
  DotsIcon,
  LayersIcon,
  PanelIcon,
  PencilIcon,
  PlusIcon,
  QuizIcon,
  RefreshIcon,
  SendIcon,
  SparkIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
  WarnIcon,
} from "../components/Icons";
import { extractDocument } from "../lib/extract";
import { DEFAULT_LEVEL, LEVELS, TRACKS, isBac, levelLabel, levelShort } from "../lib/levels";
import {
  deleteConversation,
  listConversations,
  loadConversation,
  migrateLegacy,
  newId,
  renameConversation,
  saveConversation,
  titleFrom,
  type ConvMeta,
  type LoadedDoc,
} from "../lib/conversations";
import type { AiResponse, AiTask, ChatMessage, DocPayload } from "../lib/types";

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

type Quick = { label: string; task?: AiTask; text?: string; icon?: "quiz" | "calendar" | "refresh" };

const DOC_QUICK: Quick[] = [
  { label: "اشرحلي المستند", task: "chat", text: "اشرحلي المستند ده بالتفصيل، قسمه لأجزاء وعناوين وأمثلة بسيطة." },
  { label: "امتحنّي", task: "quiz", icon: "quiz" },
  { label: "جدول مذاكرة", task: "plan", icon: "calendar" },
  { label: "لخصلي", task: "summary", icon: "refresh" },
  { label: "أسئلة متوقعة", task: "chat", text: "ايه أهم الأسئلة اللي متوقع تيجي من المستند ده؟ اكتبها وإجاباتها المختصرة." },
];

const FREE_QUICK: Quick[] = [
  { label: "اشرحلي مفهوم صعب", text: "اشرحلي مفهوم صعب في منهجي بطريقة بسيطة، وبمثال من الحياة." },
  { label: "امتحنّي شفوي", text: "امتحنّي شفوي في مادة تختارها على مستواي: اسألني سؤال واحد، استنى إجابتي، صححلي، وبعدها السؤال اللي بعده." },
  { label: "حلّي مسألة", text: "ادّيني مسألة على مستواي مع خطوات الحل كاملة، وبعدها مسألة تانية أحلها أنا." },
  { label: "خطة مراجعة", text: "اعملي خطة مراجعة لأسبوع على مستواي، ساعة كل يوم، ومحتوى كل يوم بالتفصيل." },
];

const IDEAS: { title: string; text: string; icon: "quiz" | "calendar" | "refresh" | "layers" }[] = [
  { title: "اشرحلي درس", text: "اشرحلي الفرق بين الخلية النباتية والحيوانية بالتفصيل", icon: "layers" },
  { title: "مسألة بخطواتها", text: "قانون أوم وإزاي أحل مسائل عليه خطوة بخطوة", icon: "refresh" },
  { title: "امتحنّي", text: "امتحنّي في الكيمياء العضوية وخد إجاباتي وصححلي", icon: "quiz" },
  { title: "خطة مذاكرة", text: "اعملي خطة مراجعة لأسبوع في الفيزياء على مستواي", icon: "calendar" },
];

function dayLabel(ts: number): string {
  const now = new Date();
  const then = new Date(ts);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  if (ts >= start) return "اليوم";
  if (ts >= start - day) return "أمس";
  if (ts >= start - 7 * day) return "آخر ٧ أيام";
  return "أقدم";
}

function shortTime(ts: number): string {
  const d = new Date(ts);
  const today = dayLabel(ts);
  if (today === "اليوم") {
    return d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
  }
  if (today === "أمس") return "أمس";
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "short" });
}

export default function Page() {
  const [convos, setConvos] = useState<ConvMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState(0);
  const [title, setTitle] = useState("");
  const [doc, setDoc] = useState<LoadedDoc | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [level, setLevel] = useState<string>(DEFAULT_LEVEL);
  const [track, setTrack] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [planPicker, setPlanPicker] = useState(false);
  const [ready, setReady] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [storageNote, setStorageNote] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const saveRef = useRef<(() => void) | null>(null);

  /* ---------------- mount ---------------- */

  useEffect(() => {
    migrateLegacy();
    const list = listConversations();
    setConvos(list);
    if (list[0]) {
      const conv = loadConversation(list[0].id);
      if (conv) {
        setActiveId(conv.id);
        setCreatedAt(conv.createdAt);
        setTitle(conv.title);
        setDoc(conv.doc);
        setMessages(conv.messages);
        if (conv.level) setLevel(conv.level);
        if (conv.track) setTrack(conv.track);
      }
    }
    setReady(true);
  }, []);

  /* ---------------- persistence ---------------- */

  useEffect(() => {
    if (!ready || !activeId || messages.length === 0) return;
    const doSave = () => {
      const clean = messages.filter((m) => !m.pending && m.text.trim() !== "");
      if (clean.length === 0) return;
      const convTitle = title || titleFrom(clean, doc);
      const result = saveConversation({
        id: activeId,
        title: convTitle,
        createdAt: createdAt || Date.now(),
        updatedAt: Date.now(),
        level,
        track,
        doc,
        messages: clean,
      });
      if (!result.ok) {
        setStorageNote(result.error || "مش قادر أحفظ المحادثة على الجهاز.");
        return;
      }
      if (!title) setTitle(convTitle);
      setStorageNote(
        result.docDropped
          ? "المحادثة اتحفظت من غير المستند لأن حجمه أكبر من مساحة التخزين."
          : result.trimmed
            ? "المساحة مليانة، فاتحفظ آخر ٢٠ رسالة بس."
            : null,
      );
      setConvos(listConversations());
    };
    saveRef.current = doSave;
    const handle = window.setTimeout(doSave, 400);
    return () => window.clearTimeout(handle);
  }, [activeId, createdAt, doc, level, messages, ready, title, track]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!menuId) return;
    const close = () => {
      setMenuId(null);
      setConfirmId(null);
    };
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menuId]);

  /* ---------------- helpers ---------------- */

  const apiHistory = useCallback(
    (base: ChatMessage[]) =>
      base
        .filter((m) => !m.pending && !m.error && m.text && !m.quiz && !m.plan)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text })),
    [],
  );

  const setText = useCallback((id: string, patch: Partial<ChatMessage>) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }, []);

  const ensureActive = useCallback((): string => {
    if (activeId) return activeId;
    const id = newId();
    setActiveId(id);
    setCreatedAt(Date.now());
    return id;
  }, [activeId]);

  const startNew = useCallback(() => {
    saveRef.current?.();
    saveRef.current = null;
    abortRef.current?.abort();
    setActiveId(null);
    setCreatedAt(0);
    setTitle("");
    setDoc(null);
    setMessages([]);
    setInput("");
    setNotice(null);
    setPlanPicker(false);
    setDrawer(false);
    setMenuId(null);
    setConfirmId(null);
    setRenamingId(null);
    if (inputRef.current) inputRef.current.style.height = "auto";
  }, []);

  const openConversation = useCallback((id: string) => {
    saveRef.current?.();
    saveRef.current = null;
    abortRef.current?.abort();
    const conv = loadConversation(id);
    setDrawer(false);
    setMenuId(null);
    setConfirmId(null);
    setPlanPicker(false);
    if (!conv) {
      setNotice("المحادثة دي مش موجودة على الجهاز.");
      setConvos(listConversations());
      return;
    }
    setActiveId(conv.id);
    setCreatedAt(conv.createdAt);
    setTitle(conv.title);
    setDoc(conv.doc);
    setMessages(conv.messages);
    setLevel(conv.level || DEFAULT_LEVEL);
    setTrack(conv.track || "");
    setNotice(null);
  }, []);

  /* ---------------- chat (streamed) ---------------- */

  const runChat = useCallback(
    async (opts: { task: "chat" | "summary"; text?: string; base?: ChatMessage[]; docOverride?: LoadedDoc | null }) => {
      const activeDoc = opts.docOverride !== undefined ? opts.docOverride : doc;
      const base = opts.base ?? messages;
      const userMsg: ChatMessage | null =
        opts.task === "chat" && opts.text ? { id: uid(), role: "user", text: opts.text } : null;
      const next = [...base, ...(userMsg ? [userMsg] : [])];
      const replyId = uid();
      const history = apiHistory(next);

      ensureActive();
      if (!title && userMsg) setTitle(titleFrom(next, activeDoc));

      setMessages([...next, { id: replyId, role: "assistant", text: "", pending: true, streaming: true }]);
      setBusy(true);
      setNotice(null);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ task: opts.task, doc: activeDoc?.doc ?? null, messages: history, level, track }),
        });

        const type = res.headers.get("content-type") || "";
        if (!type.includes("text/event-stream")) {
          const data = (await res.json().catch(() => null)) as AiResponse | null;
          throw new Error(data?.error || "حصلت مشكلة. جرب تاني.");
        }
        if (!res.body) throw new Error("حصلت مشكلة في الاتصال. جرب تاني.");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let text = "";
        let failure: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
          let cut = buffer.indexOf("\n\n");
          while (cut !== -1) {
            const raw = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            for (const line of raw.split("\n")) {
              if (!line.startsWith("data:")) continue;
              let event: { type?: string; text?: string; message?: string };
              try {
                event = JSON.parse(line.slice(5).trim());
              } catch {
                continue;
              }
              if (event.type === "delta" && event.text) {
                text += event.text;
                setText(replyId, { text, pending: false, streaming: true });
              } else if (event.type === "error") {
                failure = event.message || "حصلت مشكلة. جرب تاني.";
              }
            }
            cut = buffer.indexOf("\n\n");
          }
        }

        if (failure && !text) throw new Error(failure);
        if (!text) throw new Error(failure || "الرد رجع فاضي. جرب تاني.");
        setText(replyId, { text, pending: false, streaming: false });
      } catch (error) {
        const aborted = error instanceof DOMException && error.name === "AbortError";
        const message = aborted ? "وقفت الرد." : error instanceof Error ? error.message : "حصلت مشكلة. جرب تاني.";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === replyId
              ? m.text
                ? { ...m, streaming: false, pending: false }
                : { id: replyId, role: "assistant", text: message, error: true }
              : m,
          ),
        );
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [apiHistory, doc, ensureActive, level, messages, setText, title, track],
  );

  /* ---------------- quiz + plan (JSON) ---------------- */

  const runTask = useCallback(
    async (opts: { task: "quiz" | "plan"; days?: number; replaceId?: string }) => {
      if (!doc) {
        setNotice("ارفع مستند الأول عشان أعمل امتحان أو جدول منه.");
        return;
      }
      const base = messages.filter((m) => m.id !== opts.replaceId);
      const replyId = uid();
      ensureActive();
      setMessages([...base, { id: replyId, role: "assistant", text: "", pending: true }]);
      setBusy(true);
      setNotice(null);
      try {
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            task: opts.task,
            doc: doc.doc,
            messages: apiHistory(base),
            days: opts.days,
            level,
            track,
          }),
        });
        const data = (await res.json().catch(() => null)) as AiResponse | null;
        if (!res.ok || !data || !data.ok) throw new Error(data?.error || "حصلت مشكلة. جرب تاني.");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === replyId
              ? { id: replyId, role: "assistant", text: data.text || "", quiz: data.quiz ?? null, plan: data.plan ?? null }
              : m,
          ),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "حصلت مشكلة. جرب تاني.";
        setMessages((prev) =>
          prev.map((m) => (m.id === replyId ? { id: replyId, role: "assistant", text: message, error: true } : m)),
        );
      } finally {
        setBusy(false);
      }
    },
    [apiHistory, doc, ensureActive, level, messages, track],
  );

  /* ---------------- document ---------------- */

  const handleFile = useCallback(
    async (file: File) => {
      setNotice(null);
      if (file.size > 25 * 1024 * 1024) {
        setNotice("الملف كبير أوي. خليه أقل من ٢٥ ميجا.");
        return;
      }
      setExtracting(true);
      try {
        const { doc: payload, label } = await extractDocument(file);
        const loaded: LoadedDoc = { doc: payload, label, name: file.name || "المستند", size: file.size };
        saveRef.current?.();
        saveRef.current = null;
        abortRef.current?.abort();
        setActiveId(newId());
        setCreatedAt(Date.now());
        setTitle(file.name ? `مذكرة ${file.name}` : "مذكرة جديدة");
        setDoc(loaded);
        setMessages([]);
        setInput("");
        setPlanPicker(false);
        setDrawer(false);
        await runChat({ task: "summary", docOverride: loaded, base: [] });
      } catch (error) {
        const message = error instanceof Error ? error.message : "مقدرتش أقرا الملف ده. جرب ملف تاني.";
        setNotice(message);
      } finally {
        setExtracting(false);
      }
    },
    [runChat],
  );

  /* ---------------- actions ---------------- */

  const send = (text?: string) => {
    const value = (text ?? input).trim();
    if (!value || busy) return;
    setInput("");
    setPlanPicker(false);
    if (inputRef.current) inputRef.current.style.height = "auto";
    void runChat({ task: "chat", text: value });
  };

  const regenerate = (id: string) => {
    const index = messages.findIndex((m) => m.id === id);
    if (index < 0 || busy) return;
    const base = messages.slice(0, index);
    void runChat({ task: "chat", base });
  };

  const copy = async (message: ChatMessage) => {
    const text = message.text || (message.quiz ? message.quiz.title : message.plan ? message.plan.title : "");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setNotice("المتصفح مش سامح بالنسخ لوحده. اضغط مطوّل على النص وانسخه.");
    }
  };

  const startRename = (conv: ConvMeta) => {
    setRenamingId(conv.id);
    setRenameValue(conv.title);
    setMenuId(null);
    setConfirmId(null);
  };

  const commitRename = () => {
    if (!renamingId) return;
    const clean = renameValue.trim();
    if (clean) {
      renameConversation(renamingId, clean);
      if (renamingId === activeId) setTitle(clean);
      setConvos(listConversations());
    }
    setRenamingId(null);
  };

  const removeConversation = (id: string) => {
    const removingActive = id === activeId;
    if (removingActive) saveRef.current = null;
    deleteConversation(id);
    setConvos(listConversations());
    setConfirmId(null);
    setMenuId(null);
    if (removingActive) {
      startNew();
      setDrawer(true);
    }
  };

  /* ---------------- derived ---------------- */

  const levelName = useMemo(() => levelLabel(level, track), [level, track]);
  const levelTiny = useMemo(() => levelShort(level, track), [level, track]);
  const quick = doc ? DOC_QUICK : FREE_QUICK;
  const empty = messages.length === 0;
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant") return messages[i].id;
    }
    return null;
  }, [messages]);

  const groups = useMemo(() => {
    const order = ["اليوم", "أمس", "آخر ٧ أيام", "أقدم"];
    const map = new Map<string, ConvMeta[]>();
    for (const conv of convos) {
      const label = dayLabel(conv.updatedAt);
      if (!map.has(label)) map.set(label, []);
      map.get(label)!.push(conv);
    }
    return order.filter((label) => map.has(label)).map((label) => ({ label, items: map.get(label)! }));
  }, [convos]);

  if (!ready) {
    return (
      <div className="boot">
        <span className="brand-mark">
          <SparkIcon size={20} />
        </span>
      </div>
    );
  }

  const sheetView = (
    <div className="sheet-wrap" hidden={!sheet}>
      <button className="sheet-back" onClick={() => setSheet(false)} aria-label="إغلاق" />
      <div className="sheet" role="dialog" aria-label="اختار مرحلتك">
        <div className="sheet-grip" />
        <div className="sheet-head">
          <h3 className="sheet-title">بتذاكر في؟</h3>
          <button className="sheet-x" onClick={() => setSheet(false)} aria-label="إغلاق">
            <CloseIcon size={16} />
          </button>
        </div>
        <p className="sheet-sub">هيشرحلك على مستوى المنهج بتاعك بالظبط.</p>
        <div className="sheet-chips">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              className={`pill${level === l.id ? " on" : ""}`}
              onClick={() => {
                setLevel(l.id);
                if (!isBac(l.id)) {
                  setTrack("");
                  setSheet(false);
                }
              }}
            >
              {l.label}
            </button>
          ))}
        </div>
        {isBac(level) ? (
          <>
            <h4 className="sheet-title small">المسار</h4>
            <div className="sheet-chips">
              {TRACKS.map((t) => (
                <button
                  key={t.id}
                  className={`pill${track === t.id ? " on" : ""}`}
                  onClick={() => {
                    setTrack(t.id);
                    setSheet(false);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <button className="btn btn-primary wide" onClick={() => setSheet(false)}>
          تم
        </button>
      </div>
    </div>
  );

  return (
    <div className="app">
      <aside className={`sidebar${drawer ? " open" : ""}`} aria-label="المحادثات المحفوظة">
        <div className="side-top">
          <div className="brand">
            <span className="brand-mark">
              <SparkIcon size={19} />
            </span>
            <span className="brand-name">مذاكِر</span>
          </div>
          <button className="side-x" onClick={() => setDrawer(false)} aria-label="إغلاق القايمة">
            <CloseIcon size={18} />
          </button>
        </div>

        <button className="new-chat" onClick={startNew}>
          <PlusIcon size={17} />
          محادثة جديدة
        </button>

        <div className="side-scroll">
          {groups.length === 0 ? (
            <div className="side-empty">
              <p>لسه مفيش محادثات محفوظة.</p>
              <span>أول ما تسأل، المحادثة هتتحفظ هنا وترجع لها في أي وقت.</span>
            </div>
          ) : (
            groups.map((group) => (
              <div className="side-group" key={group.label}>
                <div className="side-label">{group.label}</div>
                {group.items.map((conv) => (
                  <div className={`conv${conv.id === activeId ? " active" : ""}`} key={conv.id}>
                    {renamingId === conv.id ? (
                      <form
                        className="conv-rename"
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRename();
                        }}
                      >
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setRenamingId(null);
                          }}
                          aria-label="اسم المحادثة"
                        />
                        <button type="submit" className="mini-btn on">
                          حفظ
                        </button>
                        <button type="button" className="mini-btn" onClick={() => setRenamingId(null)}>
                          إلغاء
                        </button>
                      </form>
                    ) : (
                      <>
                        <button className="conv-main" onClick={() => openConversation(conv.id)}>
                          <span className="conv-title">{conv.title}</span>
                          <span className="conv-meta">
                            {conv.hasDoc ? (
                              <>
                                <DocIcon size={11} />
                                <span className="conv-doc">{conv.docName || "مستند"}</span>
                              </>
                            ) : null}
                            <span>{shortTime(conv.updatedAt)}</span>
                          </span>
                        </button>
                        <button
                          className="conv-dots"
                          aria-label="خيارات المحادثة"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuId(menuId === conv.id ? null : conv.id);
                            setConfirmId(null);
                          }}
                        >
                          <DotsIcon size={16} />
                        </button>
                        {menuId === conv.id ? (
                          <div className="conv-menu" onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => startRename(conv)}>
                              <PencilIcon size={14} />
                              إعادة تسمية
                            </button>
                            <button
                              className="danger"
                              onClick={() => {
                                setConfirmId(conv.id);
                                setMenuId(null);
                              }}
                            >
                              <TrashIcon size={14} />
                              حذف
                            </button>
                          </div>
                        ) : null}
                        {confirmId === conv.id ? (
                          <div className="conv-menu confirm" onClick={(e) => e.stopPropagation()}>
                            <span className="confirm-text">تحذف المحادثة دي؟</span>
                            <div className="confirm-actions">
                              <button className="danger" onClick={() => removeConversation(conv.id)}>
                                حذف
                              </button>
                              <button onClick={() => setConfirmId(null)}>إلغاء</button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="side-foot">
          <button className="side-level" onClick={() => setSheet(true)}>
            <LayersIcon size={15} />
            <span>{levelName}</span>
            <ChevronIcon size={13} />
          </button>
          <p className="side-note">
            <b>محفوظة على الجهاز ده بس.</b> المحادثات والمستندات بتتخزن في المتصفح، مش على حساب أو سيرفر، فمش هتلاقيها على جهاز تاني،
            ولو مسحت بيانات المتصفح هتتمسح.
          </p>
        </div>
      </aside>

      {drawer ? <button className="scrim" onClick={() => setDrawer(false)} aria-label="إغلاق" /> : null}

      <main className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setDrawer(true)} aria-label="المحادثات">
            <PanelIcon size={18} />
          </button>
          <div className="top-main">
            <div className="top-title">{title || "محادثة جديدة"}</div>
            <button className="top-sub" onClick={() => setSheet(true)}>
              {levelTiny}
              <ChevronIcon size={11} />
            </button>
          </div>
          <button className="icon-btn" onClick={startNew} aria-label="محادثة جديدة" title="محادثة جديدة">
            <PlusIcon size={18} />
          </button>
        </header>

        {doc ? (
          <div className="docbar">
            <DocIcon size={15} />
            <span className="docbar-name">{doc.name}</span>
            <span className="docbar-meta">{doc.label}</span>
            <button
              className="docbar-x"
              onClick={() => {
                setDoc(null);
                setNotice("شلت المستند. تقدر ترفع غيره أو تسأل من المنهج.");
              }}
              aria-label="شيل المستند"
            >
              <CloseIcon size={13} />
            </button>
          </div>
        ) : null}

        {notice ? (
          <div className="alert">
            <WarnIcon size={16} />
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} aria-label="إغلاق">
              <CloseIcon size={14} />
            </button>
          </div>
        ) : null}
        {storageNote ? (
          <div className="alert soft">
            <WarnIcon size={16} />
            <span>{storageNote}</span>
            <button onClick={() => setStorageNote(null)} aria-label="إغلاق">
              <CloseIcon size={14} />
            </button>
          </div>
        ) : null}

        <div className={`msgs${empty ? " empty" : ""}`} ref={scrollRef}>
          {empty ? (
            <div className="hero">
              <span className="hero-badge">
                <SparkIcon size={14} />
                مساعد دراسة للثانوي والبكالوريا
              </span>
              <h1 className="hero-title">إزاي أقدر أساعدك النهاردة؟</h1>
              <p className="hero-sub">
                اسأل أي سؤال في منهجك، أو ارفع مذكرة أو امتحان قديم وأنا أشرحلك، أمتحنك، وأعملك جدول مذاكرة. المحادثات بتتحفظ على
                الجهاز ده عشان ترجع لها.
              </p>

              <div className="ideas">
                {IDEAS.map((idea) => (
                  <button key={idea.title} className="idea" onClick={() => send(idea.text)}>
                    <span className="idea-icon">
                      {idea.icon === "quiz" ? <QuizIcon size={16} /> : null}
                      {idea.icon === "calendar" ? <CalendarIcon size={16} /> : null}
                      {idea.icon === "refresh" ? <RefreshIcon size={16} /> : null}
                      {idea.icon === "layers" ? <LayersIcon size={16} /> : null}
                    </span>
                    <span className="idea-body">
                      <b>{idea.title}</b>
                      <span>{idea.text}</span>
                    </span>
                  </button>
                ))}
              </div>

              <button className="drop" onClick={() => fileRef.current?.click()} disabled={extracting}>
                <span className="drop-icon">{extracting ? <span className="spinner dark" /> : <UploadIcon size={19} />}</span>
                <span className="drop-text">
                  <b>{extracting ? "بقرا المستند..." : "عندك مذكرة أو امتحان قديم؟"}</b>
                  <span>ارفع PDF أو صورة، وأنا أشرحلك وأمتحنك منه. لحد ٢٥ ميجا.</span>
                </span>
              </button>
            </div>
          ) : (
            messages.map((m) => {
              if (m.role === "user") {
                return (
                  <div className="msg msg-user" key={m.id}>
                    <div className="bubble">{m.text}</div>
                    <div className="msg-actions">
                      <button onClick={() => void copy(m)} title="نسخ">
                        <CopyIcon size={13} />
                        {copiedId === m.id ? "اتنسخ" : "نسخ"}
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <div className="msg msg-bot" key={m.id}>
                  <span className="avatar">
                    <SparkIcon size={15} />
                  </span>
                  <div className="msg-body">
                    {m.quiz ? (
                      <QuizCard
                        quiz={m.quiz}
                        busy={busy}
                        onRetry={() => void runTask({ task: "quiz", replaceId: m.id })}
                        onExplain={(text) => void runChat({ task: "chat", text })}
                      />
                    ) : m.plan ? (
                      <PlanCard plan={m.plan} />
                    ) : (
                      <div className={`bubble${m.error ? " error" : ""}`}>
                        {m.pending ? (
                          <span className="typing">
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : (
                          <>
                            <Markdown text={m.text} />
                            {m.streaming ? <span className="caret-blink" /> : null}
                          </>
                        )}
                      </div>
                    )}
                    {!m.pending && m.text ? (
                      <div className="msg-actions">
                        <button onClick={() => void copy(m)} title="نسخ الرد">
                          <CopyIcon size={13} />
                          {copiedId === m.id ? "اتنسخ" : "نسخ"}
                        </button>
                        {m.id === lastAssistantId && !m.streaming ? (
                          <button onClick={() => regenerate(m.id)} disabled={busy} title="إعادة التوليد">
                            <RefreshIcon size={13} />
                            إعادة التوليد
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="composer">
          <div className="composer-wrap">
            {planPicker ? (
              <div className="card picker">
                <div className="card-head">
                  <CalendarIcon size={17} />
                  الجدول على كام يوم؟
                </div>
                <div className="chips flat">
                  {[3, 5, 7, 14].map((d) => (
                    <button
                      key={d}
                      className="chip"
                      onClick={() => {
                        setPlanPicker(false);
                        void runTask({ task: "plan", days: d });
                      }}
                    >
                      {d} أيام
                    </button>
                  ))}
                  <button className="chip" onClick={() => setPlanPicker(false)}>
                    إلغاء
                  </button>
                </div>
              </div>
            ) : null}

            {!empty ? (
              <div className="chips">
                {quick.map((q) => (
                  <button
                    key={q.label}
                    className="chip"
                    disabled={busy}
                    onClick={() => {
                      if (q.task === "plan") {
                        setPlanPicker(true);
                        return;
                      }
                      setPlanPicker(false);
                      if (q.task === "quiz") {
                        void runTask({ task: "quiz" });
                        return;
                      }
                      if (q.task === "summary") {
                        void runChat({ task: "summary" });
                        return;
                      }
                      send(q.text);
                    }}
                  >
                    {q.icon === "quiz" ? <QuizIcon size={14} /> : null}
                    {q.icon === "calendar" ? <CalendarIcon size={14} /> : null}
                    {q.icon === "refresh" ? <RefreshIcon size={14} /> : null}
                    {q.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="composer-inner">
              <button
                className="attach"
                onClick={() => fileRef.current?.click()}
                disabled={extracting}
                title={doc ? "تغيير المستند" : "ارفع مستند"}
                aria-label="ارفع مستند"
              >
                {extracting ? <span className="spinner dark" /> : <PlusIcon size={19} />}
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                placeholder={doc ? "اسأل أي حاجة في المستند..." : "اسأل أي سؤال في المنهج..."}
                onChange={(e) => {
                  setInput(e.target.value);
                  const el = e.currentTarget;
                  el.style.height = "auto";
                  el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <button
                className={`send${busy ? " stopping" : ""}`}
                onClick={() => (busy ? abortRef.current?.abort() : send())}
                disabled={!busy && !input.trim()}
                aria-label={busy ? "إيقاف" : "إرسال"}
                title={busy ? "إيقاف" : "إرسال"}
              >
                {busy ? <StopIcon size={18} /> : <SendIcon size={18} />}
              </button>
            </div>
            <div className="composer-hint">Enter للإرسال · Shift + Enter لسطر جديد · المحادثة بتتحفظ على الجهاز ده</div>
          </div>
        </div>
      </main>

      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = "";
        }}
      />

      {sheetView}
    </div>
  );
}
