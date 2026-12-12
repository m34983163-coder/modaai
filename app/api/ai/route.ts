import { NextResponse } from "next/server";
import { AiError, runAi, streamAi } from "../../../lib/ai";
import type { AiRequest, AiTask, ChatRole, DocPayload } from "../../../lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const TASKS: AiTask[] = ["chat", "quiz", "plan", "summary"];
const NEEDS_DOC: AiTask[] = ["quiz", "plan", "summary"];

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

function sse(event: Record<string, unknown>): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad("الطلب مش مفهوم. جرب تاني.");
  }

  const payload = body as Partial<AiRequest> & { stream?: boolean };
  const task = TASKS.includes(payload.task as AiTask) ? (payload.task as AiTask) : null;
  if (!task) return bad("نوع الطلب غير معروف.");

  const doc = parseDoc(payload.doc);
  if (NEEDS_DOC.includes(task) && !doc) return bad("المستند مش واضح أو فاضي. جرب ملف تاني.");

  const messages = Array.isArray(payload.messages)
    ? payload.messages
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
        .slice(-12)
        .map((m) => ({ role: m.role as ChatRole, text: m.text.slice(0, 6000) }))
    : [];

  const days = typeof payload.days === "number" && payload.days > 0 ? Math.min(Math.round(payload.days), 16) : 7;
  const level = typeof payload.level === "string" ? payload.level.slice(0, 20) : undefined;
  const track = typeof payload.track === "string" ? payload.track.slice(0, 20) : undefined;
  const req: AiRequest = { task, doc, messages, days, level, track };

  if (task === "quiz" || task === "plan") {
    try {
      const result = await runAi(req);
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof AiError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
      console.error("[ai] unexpected", error);
      return NextResponse.json({ ok: false, error: "حصلت مشكلة غير متوقعة. جرب تاني." }, { status: 500 });
    }
  }

  // chat + summary: stream the answer so the reply shows up as it is written
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let sent = false;
      try {
        for await (const delta of streamAi(req)) {
          if (!delta) continue;
          sent = true;
          controller.enqueue(sse({ type: "delta", text: delta }));
        }
        if (!sent) controller.enqueue(sse({ type: "error", message: "الرد رجع فاضي. جرب تاني." }));
        controller.enqueue(sse({ type: "done" }));
      } catch (error) {
        const message =
          error instanceof AiError ? error.message : "حصلت مشكلة في الاتصال بالذكاء الاصطناعي. جرب تاني.";
        if (!(error instanceof AiError)) console.error("[ai] stream failed", error);
        controller.enqueue(sse({ type: "error", message }));
        controller.enqueue(sse({ type: "done" }));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
