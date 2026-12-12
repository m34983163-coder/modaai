import type { DocPayload } from "./types";

const MAX_IMAGE_SIDE = 1560;
const MAX_IMAGES = 4;

export class ExtractError extends Error {}

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return pdfjs;
}

async function pdfToText(file: File): Promise<{ text: string; pages: number }> {
  const pdfjs = await loadPdfjs();
  const buffer = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const pages = Math.min(pdf.numPages, 80);
  const chunks: string[] = [];
  for (let i = 1; i <= pages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const line = content.items
      .map((item) => ("str" in item ? item.str : "") + ("hasEOL" in item && item.hasEOL ? "\n" : " "))
      .join(" ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (line) chunks.push(line);
  }
  return { text: chunks.join("\n\n"), pages: pdf.numPages };
}

async function pdfToImages(file: File): Promise<string[]> {
  const pdfjs = await loadPdfjs();
  const buffer = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const count = Math.min(pdf.numPages, MAX_IMAGES);
  const out: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_IMAGE_SIDE / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale: Math.max(scale, 1) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    out.push(canvas.toDataURL("image/jpeg", 0.82).split(",")[1] || "");
  }
  return out.filter(Boolean);
}

export async function imageToBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ExtractError("مش قادر أقرا الصورة دي. جرب صورة تانية.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const data = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  if (!data) throw new ExtractError("مش قادر أقرا الصورة دي. جرب صورة تانية.");
  return data;
}

export type ExtractResult = {
  doc: DocPayload;
  label: string;
};

export async function extractDocument(file: File): Promise<ExtractResult> {
  const name = file.name || "المستند";
  const type = (file.type || "").toLowerCase();

  if (type === "application/pdf" || name.toLowerCase().endsWith(".pdf")) {
    const { text, pages } = await pdfToText(file);
    if (text.replace(/\s/g, "").length >= 120) {
      return { doc: { kind: "text", name, text }, label: `PDF · ${pages} صفحة` };
    }
    const images = await pdfToImages(file);
    if (images.length === 0) {
      throw new ExtractError("الـ PDF ده صور ومفيش فيه نص، ومقدرتش أحوله صور. جرب تصور الصفحات بموبايلك.");
    }
    return { doc: { kind: "image", name, images, mime: "image/jpeg" }, label: `PDF مصور · ${images.length} صفحة` };
  }

  if (type.startsWith("image/")) {
    const data = await imageToBase64(file);
    return { doc: { kind: "image", name, images: [data], mime: "image/jpeg" }, label: "صورة" };
  }

  throw new ExtractError("الملف لازم يكون PDF أو صورة (JPG أو PNG).");
}

export function prettySize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;
}
