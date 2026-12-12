import { NextResponse } from "next/server";
import { AiError, runAi } from "../../../lib/ai";
import type { AiRequest, AiTask, ChatRole, DocPayload } from "../../../lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const TASKS: AiTask[] = ["chat", "quiz", "plan", "summary"];

function bad(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

function parseDoc(value: unknown): DocPayload | null {
  const doc = value as { kind?: unknown; name?: unknown; text?: unknown; images?: unknown; mime?: unknown };
  if (!doc || typeof doc !== "object") return null;
  const name = typeof doc.name === "string" ? doc.name.slice(0, 160) : "المستند";
  if (doc.kind === "text") {
    if (typeof doc.text !== "string") return null;
    const text = doc.text.slice(0, 200000);
    if (text.trim().length < 10) return null;
    return { kind: "text", name, text };
  }
  if (doc.kind === "image") {
    if (!Array.isArray(doc.images)) return null;
    const images = doc.images
      .filter((img): img is string => typeof img === "string" && img.length > 100)
      .slice(0, 4)
      .map((img) => img.replace(/^data:[^;]+;base64,/, ""));
    if (images.length === 0) return null;
    const mime = typeof doc.mime === "string" && doc.mime.startsWith("image/") ? doc.mime : "image/jpeg";
    return { kind: "image", name, images, mime };
  }
  return null;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad("الطلب مش مفهوم. جرب تاني.");
  }

  const payload = body as Partial<AiRequest>;
  const task = TASKS.includes(payload.task as AiTask) ? (payload.task as AiTask) : null;
  if (!task) return bad("نوع الطلب غير معروف.");

  const doc = parseDoc(payload.doc);
  if (!doc) return bad("المستند مش واضح أو فاضي. جرب ملف تاني.");

  const messages = Array.isArray(payload.messages)
    ? payload.messages
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
        .slice(-12)
        .map((m) => ({ role: m.role as ChatRole, text: m.text.slice(0, 6000) }))
    : [];

  const days = typeof payload.days === "number" && payload.days > 0 ? Math.min(Math.round(payload.days), 16) : 7;

  try {
    const result = await runAi({ task, doc, messages, days });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[ai] unexpected", error);
    return NextResponse.json({ ok: false, error: "حصلت مشكلة غير متوقعة. جرب تاني." }, { status: 500 });
  }
}
