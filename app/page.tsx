"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "../components/Markdown";
import PlanCard from "../components/PlanCard";
import QuizCard from "../components/QuizCard";
import {
  CalendarIcon,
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
import { clearState, loadState, saveState } from "../lib/store";
import type { AiResponse, AiTask, ChatMessage, DocPayload } from "../lib/types";

type LoadedDoc = { doc: DocPayload; label: string; name: string; size: number };

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const FEATURES = [
  { icon: <SparkIcon size={16} />, title: "شرح مبسط", text: "يفككلك المستند نقطة نقطة" },
  { icon: <QuizIcon size={16} />, title: "امتحان وتصحيح", text: "٥ أسئلة ويصححلك" },
  { icon: <CalendarIcon size={16} />, title: "جدول مذاكرة", text: "خطة على قد أيامك" },
  { icon: <DocIcon size={16} />, title: "أي سؤال", text: "يسأل جوه المستند" },
];

const QUICK = [
  { label: "اشرحلي المستند", task: "chat" as AiTask, text: "اشرحلي المستند ده بالتفصيل، قسمه لأجزاء وعناوين وأمثلة بسيطة." },
  { label: "امتحنّي", task: "quiz" as AiTask },
  { label: "جدول مذاكرة", task: "plan" as AiTask },
  { label: "لخصلي", task: "summary" as AiTask },
  { label: "أسئلة متوقعة", task: "chat" as AiTask, text: "ايه أهم الأسئلة اللي متوقع تيجي من المستند ده؟ اكتبها وإجاباتها المختصرة." },
];

export default function Page() {
  const [doc, setDoc] = useState<LoadedDoc | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [over, setOver] = useState(false);
  const [planPicker, setPlanPicker] = useState(false);
  const [ready, setReady] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const saved = loadState();
    if (saved) {
      setDoc(saved.doc);
      setMessages(saved.messages);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !doc) return;
    saveState({ doc, messages: messages.filter((m) => !m.pending) });
  }, [doc, messages, ready]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const run = useCallback(
    async (opts: { task: AiTask; text?: string; days?: number; docOverride?: LoadedDoc; base?: ChatMessage[]; replaceId?: string }) => {
      const activeDoc = opts.docOverride ?? doc;
      if (!activeDoc) return;
      const base = (opts.base ?? messages).filter((m) => m.id !== opts.replaceId);
      const userMsg: ChatMessage | null =
        opts.task === "chat" && opts.text ? { id: uid(), role: "user", text: opts.text } : null;
      const pendingId = uid();
      const apiMessages = [...base, ...(userMsg ? [userMsg] : [])]
        .filter((m) => !m.pending && !m.error && m.text && !m.quiz && !m.plan)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      setMessages([...base, ...(userMsg ? [userMsg] : []), { id: pendingId, role: "assistant", text: "", pending: true }]);
      setBusy(true);
      setNotice(null);

      try {
        const res = await fetch("/api/ai", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ task: opts.task, doc: activeDoc.doc, messages: apiMessages, days: opts.days }),
        });
        const data = (await res.json().catch(() => null)) as AiResponse | null;
        if (!res.ok || !data || !data.ok) throw new Error(data?.error || "حصلت مشكلة. جرب تاني.");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? { id: pendingId, role: "assistant", text: data.text || "", quiz: data.quiz ?? null, plan: data.plan ?? null }
              : m,
          ),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "حصلت مشكلة. جرب تاني.";
        setMessages((prev) => prev.map((m) => (m.id === pendingId ? { id: pendingId, role: "assistant", text: message, error: true } : m)));
      } finally {
        setBusy(false);
      }
    },
    [doc, messages],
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
        await run({ task: "summary", docOverride: loaded, base: [] });
      } catch (error) {
        const message = error instanceof Error ? error.message : "مقدرتش أقرا الملف ده. جرب ملف تاني.";
        setNotice(message);
      } finally {
        setExtracting(false);
      }
    },
    [run],
  );

  const send = () => {
    const text = input.trim();
    if (!text || busy || !doc) return;
    setInput("");
    setPlanPicker(false);
    void run({ task: "chat", text });
  };

  const reset = () => {
    if (busy) return;
    if (messages.length > 1 && !window.confirm("تبدأ بمستند جديد؟ الشات الحالي هيتمسح.")) return;
    clearState();
    setDoc(null);
    setMessages([]);
    setNotice(null);
    setInput("");
    setPlanPicker(false);
  };

  if (!ready) {
    return <div className="app" />;
  }

  if (!doc) {
    return (
      <div className="app">
        <div className="shell landing">
          <div className="brand">
            <span className="brand-mark">
              <SparkIcon size={20} />
            </span>
            مذاكِر
          </div>

          <div>
            <h1 className="hero-title">
              ارفع مستندك، <em>واسألني</em> عليه
            </h1>
            <p className="hero-sub">
              أي PDF أو صورة لصفحات كشكولك، وأنا أشرحلك، أمتحنك، وأعملك جدول مذاكرة — بالعربي وعلى طول.
            </p>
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
              {extracting ? (
                <span className="spinner" style={{ borderColor: "#c9e5e0", borderTopColor: "var(--primary)" }} />
              ) : (
                <UploadIcon size={26} />
              )}
            </div>
            <p className="drop-title">{extracting ? "بقرا المستند..." : "اختار ملف PDF أو صورة"}</p>
            <p className="drop-hint">PDF · JPG · PNG — لحد ٢٥ ميجا</p>
            <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={extracting}>
              {extracting ? "استنى شوية..." : "ارفع المستند"}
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
                <span className="feature-ico">{f.icon}</span>
                <div>
                  <b>{f.title}</b>
                  <span>{f.text}</span>
                </div>
              </div>
            ))}
          </div>

          <p className="note">المستند بيتبعت لموديل الذكاء الاصطناعي عشان يجاوبك، ومش بيتخزن على السيرفر.</p>
        </div>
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
          <div className="doc-chip">
            <DocIcon size={16} />
            <span className="name">{doc.name}</span>
            <span className="meta">{doc.label}</span>
          </div>
          <button className="icon-btn" onClick={reset} title="مستند جديد" aria-label="مستند جديد">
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
                  onRetry={() => void run({ task: "quiz", replaceId: m.id })}
                  onExplain={(text) => void run({ task: "chat", text })}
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
                    <Markdown text={m.text} />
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
            <div className="card" style={{ padding: 12, marginBottom: 8 }}>
              <div className="card-head" style={{ marginBottom: 8 }}>
                <CalendarIcon size={17} />
                الجدول على كام يوم؟
              </div>
              <div className="chips" style={{ padding: 0 }}>
                {[3, 5, 7, 14].map((d) => (
                  <button
                    key={d}
                    className="chip"
                    onClick={() => {
                      setPlanPicker(false);
                      void run({ task: "plan", days: d });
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
            {QUICK.map((q) => (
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
                  void run({ task: q.task, text: q.text });
                }}
              >
                {q.task === "quiz" ? <QuizIcon size={15} /> : null}
                {q.task === "plan" ? <CalendarIcon size={15} /> : null}
                {q.task === "summary" ? <RefreshIcon size={15} /> : null}
                {q.label}
              </button>
            ))}
          </div>

          <div className="composer-inner">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              placeholder="اسأل أي حاجة في المستند..."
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
            <button className="send" onClick={send} disabled={busy || !input.trim()} aria-label="إرسال">
              {busy ? <span className="spinner" /> : <SendIcon size={20} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
