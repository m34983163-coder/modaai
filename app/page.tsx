"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "../components/Markdown";
import PlanCard from "../components/PlanCard";
import QuizCard from "../components/QuizCard";
import {
  CalendarIcon,
  ChevronIcon,
  DocIcon,
  PlusIcon,
  QuizIcon,
  RefreshIcon,
  SendIcon,
  SparkIcon,
  UploadIcon,
  WarnIcon,
} from "../components/Icons";
import { extractDocument } from "../lib/extract";
import { DEFAULT_LEVEL, LEVELS, TRACKS, isBac, levelLabel, levelShort } from "../lib/levels";
import { clearState, loadState, saveState } from "../lib/store";
import type { AiResponse, AiTask, ChatMessage, DocPayload } from "../lib/types";

type LoadedDoc = { doc: DocPayload; label: string; name: string; size: number };

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const DOC_QUICK: { label: string; task: AiTask; text?: string; icon?: "quiz" | "calendar" | "refresh" }[] = [
  { label: "اشرحلي المستند", task: "chat", text: "اشرحلي المستند ده بالتفصيل، قسمه لأجزاء وعناوين وأمثلة بسيطة." },
  { label: "امتحنّي", task: "quiz", icon: "quiz" },
  { label: "جدول مذاكرة", task: "plan", icon: "calendar" },
  { label: "لخصلي", task: "summary", icon: "refresh" },
  { label: "أسئلة متوقعة", task: "chat", text: "ايه أهم الأسئلة اللي متوقع تيجي من المستند ده؟ اكتبها وإجاباتها المختصرة." },
];

const FREE_QUICK: { label: string; text: string; icon?: "quiz" | "calendar" | "refresh" }[] = [
  { label: "اشرحلي مفهوم صعب", text: "اشرحلي مفهوم صعب في منهجي بطريقة بسيطة، وبمثال من الحياة." },
  { label: "امتحنّي شفوي", text: "امتحنّي شفوي في مادة تختارها على مستواي: اسألني سؤال واحد، استنى إجابتي، صححلي، وبعدها السؤال اللي بعده." },
  { label: "حلّي مسألة", text: "ادّيني مسألة على مستواي مع خطوات الحل كاملة، وبعدها مسألة تانية أحلها أنا." },
  { label: "خطة مراجعة", text: "اعملي خطة مراجعة لأسبوع على مستواي، ساعة كل يوم، ومحتوى كل يوم بالتفصيل." },
  { label: "أسئلة متوقعة", text: "ايه أهم الأسئلة المتوقعة في منهج الثانوي المصري في المادة اللي هسألك عنها؟" },
];

const IDEAS = [
  "اشرحلي الفرق بين الخلية النباتية والحيوانية",
  "قانون أوم وإزاي أحل مسائل عليه",
  "ملخص لأهم قوانين الحركة",
  "امتحنّي في الكيمياء العضوية",
];

const FEATURES = [
  { title: "على منهجك بالظبط", text: "ثانوي عام وبكالوريا، بمصطلحات الكتاب وطريقة الامتحان" },
  { title: "أي سؤال علمي", text: "من غير مستند: شرح، مسائل، مراجعة" },
  { title: "امتحانات وتصحيح", text: "٥ أسئلة اختيار من متعدد ودرجتك في الآخر" },
  { title: "جدول مذاكرة", text: "خطة على قد أيامك من مذكرتك" },
];

export default function Page() {
  const [doc, setDoc] = useState<LoadedDoc | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [level, setLevel] = useState<string>(DEFAULT_LEVEL);
  const [track, setTrack] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [over, setOver] = useState(false);
  const [planPicker, setPlanPicker] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [ready, setReady] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const saved = loadState();
    if (saved) {
      setDoc(saved.doc);
      setMessages(saved.messages);
      if (saved.level) setLevel(saved.level);
      if (saved.track) setTrack(saved.track);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveState({ doc, messages: messages.filter((m) => !m.pending && !m.streaming), level, track });
  }, [doc, messages, level, track, ready]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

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

  /* ---- chat + summary: streamed, so the answer shows up while it is written ---- */
  const stream = useCallback(
    async (opts: { task: "chat" | "summary"; text?: string; docOverride?: LoadedDoc | null; base?: ChatMessage[] }) => {
      const activeDoc = opts.docOverride !== undefined ? opts.docOverride : doc;
      const base = opts.base ?? messages;
      const userMsg: ChatMessage | null =
        opts.task === "chat" && opts.text ? { id: uid(), role: "user", text: opts.text } : null;
      const replyId = uid();
      const history = apiHistory([...base, ...(userMsg ? [userMsg] : [])]);

      setMessages([
        ...base,
        ...(userMsg ? [userMsg] : []),
        { id: replyId, role: "assistant", text: "", pending: true, streaming: true },
      ]);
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
    [doc, messages, apiHistory, level, track, setText],
  );

  /* ---- quiz + plan: JSON ---- */
  const runTask = useCallback(
    async (opts: { task: "quiz" | "plan"; days?: number; replaceId?: string }) => {
      if (!doc) return;
      const base = messages.filter((m) => m.id !== opts.replaceId);
      const replyId = uid();
      setMessages([...base, { id: replyId, role: "assistant", text: "", pending: true }]);
      setBusy(true);
      setNotice(null);
      try {
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ task: opts.task, doc: doc.doc, messages: apiHistory(base), days: opts.days, level, track }),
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
        setMessages((prev) => prev.map((m) => (m.id === replyId ? { id: replyId, role: "assistant", text: message, error: true } : m)));
      } finally {
        setBusy(false);
      }
    },
    [doc, messages, apiHistory, level, track],
  );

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
        setDoc(loaded);
        setMessages([]);
        setInput("");
        setPlanPicker(false);
        await stream({ task: "summary", docOverride: loaded, base: [] });
      } catch (error) {
        const message = error instanceof Error ? error.message : "مقدرتش أقرا الملف ده. جرب ملف تاني.";
        setNotice(message);
      } finally {
        setExtracting(false);
      }
    },
    [stream],
  );

  const send = (text?: string) => {
    const value = (text ?? input).trim();
    if (!value || busy) return;
    setInput("");
    setPlanPicker(false);
    if (inputRef.current) inputRef.current.style.height = "auto";
    void stream({ task: "chat", text: value });
  };

  const reset = () => {
    abortRef.current?.abort();
    clearState();
    setDoc(null);
    setMessages([]);
    setNotice(null);
    setInput("");
    setPlanPicker(false);
  };

  const levelName = useMemo(() => levelLabel(level, track), [level, track]);
  const levelTiny = useMemo(() => levelShort(level, track), [level, track]);
  const quick = doc ? DOC_QUICK : FREE_QUICK;
  const showLanding = !doc && messages.length === 0;

  if (!ready) {
    return <div className="app" />;
  }

  const picker = (
    <div className="sheet-wrap" hidden={!sheet}>
      <button className="sheet-back" onClick={() => setSheet(false)} aria-label="إغلاق" />
      <div className="sheet" role="dialog" aria-label="اختار مرحلتك">
        <div className="sheet-grip" />
        <h3 className="sheet-title">بتذاكر في؟</h3>
        <p className="sheet-sub">هيشرحلك على مستوى المنهج بتاعك بالظبط.</p>
        <div className="sheet-chips">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              className={`pill${level === l.id ? " on" : ""}`}
              onClick={() => {
                setLevel(l.id);
                if (!isBac(l.id)) setSheet(false);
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

  if (showLanding) {
    return (
      <div className="app">
        <div className="shell landing">
          <div className="brand-row">
            <div className="brand">
              <span className="brand-mark">
                <SparkIcon size={20} />
              </span>
              مذاكِر
            </div>
            <button className="level-chip" onClick={() => setSheet(true)}>
              {levelName}
              <ChevronIcon size={13} />
            </button>
          </div>

          <div className="hero">
            <h1 className="hero-title">
              مساعدك في <em>الثانوية</em>
              <br />
              من أول سؤال لآخر امتحان
            </h1>
            <p className="hero-sub">
              اسأل أي سؤال علمي على منهج الثانوي العام أو البكالوريا، أو ارفع مذكرتك وأنا أشرحلك، أمتحنك، وأعملك جدول مذاكرة.
            </p>
          </div>

          <div className="ask">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              placeholder="اسأل أي سؤال في المنهج..."
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button className="send" onClick={() => send()} disabled={!input.trim()} aria-label="إرسال">
              <SendIcon size={20} />
            </button>
          </div>

          <div className="chips">
            {IDEAS.map((idea) => (
              <button key={idea} className="chip" onClick={() => send(idea)}>
                {idea}
              </button>
            ))}
          </div>

          <div
            className={`drop${over ? " over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
          >
            <div className="drop-icon">
              {extracting ? <span className="spinner dark" /> : <UploadIcon size={22} />}
            </div>
            <div className="drop-text">
              <b>{extracting ? "بقرا المستند..." : "عندك مذكرة أو امتحان قديم؟"}</b>
              <span>ارفع PDF أو صورة، وأنا أشرحلك وأمتحنك منه. لحد ٢٥ ميجا.</span>
            </div>
            <button className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={extracting}>
              ارفع المستند
            </button>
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
          </div>

          {notice ? (
            <div className="alert">
              <WarnIcon size={17} />
              <span>{notice}</span>
            </div>
          ) : null}

          <div className="features">
            {FEATURES.map((f) => (
              <div className="feature" key={f.title}>
                <b>{f.title}</b>
                <span>{f.text}</span>
              </div>
            ))}
          </div>

          <p className="note">مستندك بيتبعت لموديل الذكاء الاصطناعي عشان يجاوبك، ومش بيتخزن على السيرفر.</p>
        </div>
        {picker}
      </div>
    );
  }

  return (
    <div className="app chat">
      <header className="topbar">
        <div className="shell topbar-inner">
          <span className="brand-mark">
            <SparkIcon size={18} />
          </span>
          <div className="top-main">
            <div className="top-title">مذاكِر</div>
            <button className="top-level" onClick={() => setSheet(true)}>
              {levelTiny}
              <ChevronIcon size={12} />
            </button>
          </div>
          {doc ? (
            <div className="doc-chip">
              <DocIcon size={15} />
              <span className="name">{doc.name}</span>
              <span className="meta">{doc.label}</span>
            </div>
          ) : null}
          <button className="icon-btn" onClick={reset} title="محادثة جديدة" aria-label="محادثة جديدة">
            <PlusIcon size={18} />
          </button>
        </div>
      </header>

      <div className="shell msgs" ref={scrollRef}>
        {messages.map((m) => {
          if (m.role === "user") {
            return (
              <div className="msg msg-user" key={m.id}>
                <div className="bubble">{m.text}</div>
              </div>
            );
          }
          return (
            <div className="msg msg-bot" key={m.id}>
              <span className="avatar">
                <SparkIcon size={16} />
              </span>
              {m.quiz ? (
                <QuizCard
                  quiz={m.quiz}
                  busy={busy}
                  onRetry={() => void runTask({ task: "quiz", replaceId: m.id })}
                  onExplain={(text) => void stream({ task: "chat", text })}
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
            </div>
          );
        })}
      </div>

      <div className="composer">
        <div className="shell">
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

          <div className="chips">
            {quick.map((q) => (
              <button
                key={q.label}
                className="chip"
                disabled={busy}
                onClick={() => {
                  if ("task" in q && q.task === "plan") {
                    setPlanPicker(true);
                    return;
                  }
                  setPlanPicker(false);
                  if ("task" in q && q.task === "quiz") {
                    void runTask({ task: "quiz" });
                    return;
                  }
                  if ("task" in q && q.task === "summary") {
                    void stream({ task: "summary" });
                    return;
                  }
                  send(q.text);
                }}
              >
                {q.icon === "quiz" ? <QuizIcon size={15} /> : null}
                {q.icon === "calendar" ? <CalendarIcon size={15} /> : null}
                {q.icon === "refresh" ? <RefreshIcon size={15} /> : null}
                {q.label}
              </button>
            ))}
          </div>

          <div className="composer-inner">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              placeholder={doc ? "اسأل أي حاجة في المستند..." : "اسأل أي سؤال في المنهج..."}
              onChange={(e) => {
                setInput(e.target.value);
                const el = e.currentTarget;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button
              className="send"
              onClick={() => (busy ? abortRef.current?.abort() : send())}
              disabled={!busy && !input.trim()}
              aria-label={busy ? "إيقاف" : "إرسال"}
            >
              {busy ? <span className="stop" /> : <SendIcon size={20} />}
            </button>
          </div>
        </div>
      </div>
      {picker}
    </div>
  );
}
