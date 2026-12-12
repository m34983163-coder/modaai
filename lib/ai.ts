import { systemPrompt, userText } from "./prompts";
import type { AiRequest, AiResponse, PlanDay, Quiz, QuizQuestion, StudyPlan } from "./types";

const ANTHROPIC_URL = process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
const GEMINI_URL = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";

type Provider = "anthropic" | "gemini";

function pickProvider(): { provider: Provider; key: string } | null {
  const anthropic = (process.env.ANTHROPIC_API_KEY || "").trim();
  const gemini = (process.env.GEMINI_API_KEY || "").trim();
  if (anthropic) return { provider: "anthropic", key: anthropic };
  if (gemini) return { provider: "gemini", key: gemini };
  return null;
}

function defaultModel(provider: Provider): string {
  const fromEnv = (process.env.AI_MODEL || "").trim();
  if (fromEnv) return fromEnv;
  return provider === "anthropic" ? "claude-sonnet-4-5" : "gemini-2.5-flash";
}

export class AiError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

function friendlyStatus(status: number, provider: Provider): string {
  if (status === 401 || status === 403) {
    return provider === "anthropic"
      ? "مفتاح Anthropic مش صح. راجع قيمة ANTHROPIC_API_KEY في Vercel."
      : "مفتاح Gemini مش صح. راجع قيمة GEMINI_API_KEY في Vercel.";
  }
  if (status === 429) return "الاستخدام زاد عن الحد المسموح. استنى دقيقة وجرب تاني.";
  if (status === 400) return "الموديل رفض الطلب. لو المستند كبير أوي جرب ملف أصغر.";
  if (status === 404) return "اسم الموديل غلط. ظبط المتغير AI_MODEL في Vercel.";
  if (status >= 500) return "خدمة الذكاء الاصطناعي واقعة دلوقتي. جرب تاني بعد شوية.";
  return "حصلت مشكلة في الاتصال بالذكاء الاصطناعي. جرب تاني.";
}

type Turn = { role: "user" | "assistant"; text: string };

function history(req: AiRequest): Turn[] {
  const turns = req.messages
    .filter((m) => m.text && m.text.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, text: m.text }));
  return turns;
}

async function callAnthropic(req: AiRequest, key: string): Promise<string> {
  const model = defaultModel("anthropic");
  const turns = history(req);
  const messages: unknown[] = [];
  const doc = req.doc;

  if (doc.kind === "image") {
    const mediaType = doc.mime || "image/jpeg";
    const blocks: unknown[] = doc.images.slice(0, 4).map((data) => ({
      type: "image",
      source: { type: "base64", media_type: mediaType, data },
    }));
    blocks.push({ type: "text", text: "دي صور المستند اللي عايز أذاكر منه." });
    messages.push({ role: "user", content: blocks });
    messages.push({ role: "assistant", content: [{ type: "text", text: "تمام، قريت المستند. اسألني." }] });
  }

  for (const turn of turns) {
    messages.push({ role: turn.role, content: [{ type: "text", text: turn.text }] });
  }
  if (req.task !== "chat") {
    messages.push({ role: "user", content: [{ type: "text", text: userText(req) }] });
  }
  if (messages.length === 0) {
    messages.push({ role: "user", content: [{ type: "text", text: userText(req) }] });
  }

  const res = await fetch(`${ANTHROPIC_URL}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: req.task === "chat" ? 1400 : 2200,
      temperature: 0.4,
      system: systemPrompt(req),
      messages,
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[ai] anthropic error", res.status, detail.slice(0, 500));
    throw new AiError(friendlyStatus(res.status, "anthropic"), res.status);
  }

  const data = await res.json();
  const parts = Array.isArray(data?.content) ? data.content : [];
  const text = parts
    .filter((p: { type?: string }) => p?.type === "text")
    .map((p: { text?: string }) => p.text || "")
    .join("\n")
    .trim();
  if (!text) throw new AiError("الرد رجع فاضي. جرب تاني.", 502);
  return text;
}

async function callGemini(req: AiRequest, key: string): Promise<string> {
  const model = defaultModel("gemini");
  const turns = history(req);
  const contents: unknown[] = [];
  const doc = req.doc;

  if (doc.kind === "image") {
    const mediaType = doc.mime || "image/jpeg";
    const parts: unknown[] = doc.images.slice(0, 4).map((data) => ({
      inlineData: { mimeType: mediaType, data },
    }));
    parts.push({ text: "دي صور المستند اللي عايز أذاكر منه." });
    contents.push({ role: "user", parts });
    contents.push({ role: "model", parts: [{ text: "تمام، قريت المستند. اسألني." }] });
  }

  for (const turn of turns) {
    contents.push({ role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.text }] });
  }
  if (req.task !== "chat" || contents.length === 0) {
    contents.push({ role: "user", parts: [{ text: userText(req) }] });
  }

  const res = await fetch(`${GEMINI_URL}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt(req) }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 2400 },
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("[ai] gemini error", res.status, detail.slice(0, 500));
    throw new AiError(friendlyStatus(res.status, "gemini"), res.status);
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  const text = (Array.isArray(parts) ? parts : [])
    .map((p: { text?: string }) => p?.text || "")
    .join("\n")
    .trim();
  if (!text) throw new AiError("الرد رجع فاضي. جرب تاني.", 502);
  return text;
}

function extractJson(raw: string): unknown {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function cleanText(value: unknown, max = 400): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function toQuiz(raw: unknown): Quiz | null {
  const obj = raw as { title?: unknown; questions?: unknown };
  if (!obj || !Array.isArray(obj.questions)) return null;
  const questions: QuizQuestion[] = [];
  for (const item of obj.questions) {
    const q = item as { question?: unknown; options?: unknown; answer?: unknown; why?: unknown };
    const question = cleanText(q.question);
    const options = Array.isArray(q.options) ? q.options.map((o) => cleanText(o, 220)).filter(Boolean) : [];
    const answer = typeof q.answer === "number" ? q.answer : Number(q.answer);
    if (!question || options.length < 2 || !Number.isInteger(answer)) continue;
    if (answer < 0 || answer >= options.length) continue;
    questions.push({ question, options, answer, why: cleanText(q.why, 500) });
    if (questions.length === 5) break;
  }
  if (questions.length < 2) return null;
  return { title: cleanText(obj.title, 120) || "امتحان من المستند", questions };
}

function toPlan(raw: unknown): StudyPlan | null {
  const obj = raw as { title?: unknown; days?: unknown; tips?: unknown };
  if (!obj || !Array.isArray(obj.days)) return null;
  const days: PlanDay[] = [];
  for (const item of obj.days) {
    const d = item as { day?: unknown; title?: unknown; tasks?: unknown; minutes?: unknown };
    const tasks = Array.isArray(d.tasks) ? d.tasks.map((t) => cleanText(t, 220)).filter(Boolean) : [];
    const title = cleanText(d.title, 140);
    if (!title && tasks.length === 0) continue;
    const minutes = Number(d.minutes);
    days.push({
      day: cleanText(d.day, 40) || `اليوم ${days.length + 1}`,
      title: title || "مراجعة",
      tasks,
      minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(Math.round(minutes), 300) : 45,
    });
    if (days.length === 16) break;
  }
  if (days.length === 0) return null;
  const tips = Array.isArray(obj.tips) ? obj.tips.map((t) => cleanText(t, 220)).filter(Boolean).slice(0, 4) : [];
  return { title: cleanText(obj.title, 120) || "جدول المذاكرة", days, tips };
}

export async function runAi(req: AiRequest): Promise<AiResponse> {
  const picked = pickProvider();
  if (!picked) {
    throw new AiError(
      "مفيش مفتاح للذكاء الاصطناعي متظبط. ضيف GEMINI_API_KEY أو ANTHROPIC_API_KEY في Environment Variables على Vercel.",
      500,
    );
  }
  if (req.doc.kind === "text" && req.doc.text.trim().length < 20) {
    throw new AiError("مقدرتش أقرا نص من المستند ده. جرب صورة أوضح أو PDF فيه نص.", 422);
  }

  const raw = picked.provider === "anthropic" ? await callAnthropic(req, picked.key) : await callGemini(req, picked.key);

  if (req.task === "quiz") {
    const quiz = toQuiz(extractJson(raw));
    if (!quiz) return { ok: true, text: raw, provider: picked.provider };
    return { ok: true, quiz, text: quiz.title, provider: picked.provider };
  }

  if (req.task === "plan") {
    const plan = toPlan(extractJson(raw));
    if (!plan) return { ok: true, text: raw, provider: picked.provider };
    return { ok: true, plan, text: plan.title, provider: picked.provider };
  }

  return { ok: true, text: raw, provider: picked.provider };
}
