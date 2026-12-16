import type { CodeFile } from './codefiles';

/**
 * Some answers ignore the file blocks and hand the student a data: URI, or a
 * base64 page hidden behind "اضغط على الرابط ده". On a phone that is a wall of
 * text with nothing to tap, so those payloads are pulled out of the answer and
 * turned into real files the chat can offer exactly like a code block.
 */

const NAME_RE = /^[\w./-]{1,64}\.(?:html?|css|js|mjs|json|txt|svg|py|md)$/i;
const NAME_IN_TEXT = /([\w-]{1,40}\.(?:html?|css|js|mjs|json|txt|svg|py|md))\b/i;
const MIME_RE = /^data:([\w.+-]+\/[\w.+-]+)/i;
const MAX_FILES = 8;

function nameFromLabel(label: string, mime: string): string {
  const clean = (label || '').replace(/[«»"'`]/g, ' ').trim();
  if (NAME_RE.test(clean)) return clean;
  const found = NAME_IN_TEXT.exec(clean);
  if (found) return found[1];
  if (/html/.test(mime)) return 'index.html';
  if (/css/.test(mime)) return 'style.css';
  if (/javascript|ecmascript/.test(mime)) return 'script.js';
  if (/json/.test(mime)) return 'data.json';
  if (/svg/.test(mime)) return 'image.svg';
  return 'file.txt';
}

function decodePayload(uri: string): string | null {
  const comma = uri.indexOf(',');
  if (comma < 0) return null;
  const meta = uri.slice(0, comma);
  const payload = uri.slice(comma + 1);
  if (/;base64/i.test(meta)) {
    try {
      const binary = atob(payload.replace(/\s+/g, ''));
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }
  try {
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

export type Extracted = { text: string; files: CodeFile[] };

const LINK_MARK = '](data:';

/**
 * Pulls data: URIs out of an answer. The text keeps a `reko-file:N` marker.
 *
 * The payload is read by walking to the matching closing paren instead of a
 * regex: a data: URI carries a whole page, and `getElementById('n')` inside it
 * makes a lazy `[^)]+` stop in the middle of the file.
 */
export function extractDataFiles(input: string): Extracted {
  const source = input || '';
  if (!/data:[a-z]+\//i.test(source)) return { text: source, files: [] };

  const files: CodeFile[] = [];
  const byContent = new Map<string, number>();

  const keep = (uri: string, label: string): string | null => {
    const mime = (MIME_RE.exec(uri)?.[1] || '').toLowerCase();
    const content = decodePayload(uri);
    if (content == null || !content.trim()) return null;
    const key = `${mime}|${content.length}|${content.slice(0, 80)}`;
    const seen = byContent.get(key);
    if (seen != null) return `[${files[seen].name}](reko-file:${seen})`;
    if (files.length >= MAX_FILES) return null;
    const name = nameFromLabel(label, mime);
    files.push({ name, content });
    byContent.set(key, files.length - 1);
    return `[${name}](reko-file:${files.length - 1})`;
  };

  // 1. [اضغط على الرابط ده](data:text/html;charset=utf-8,...)
  let text = '';
  let cursor = 0;
  for (;;) {
    const at = source.indexOf(LINK_MARK, cursor);
    if (at < 0) {
      text += source.slice(cursor);
      break;
    }
    const labelStart = source.lastIndexOf('[', at);
    const label = labelStart < cursor ? '' : source.slice(labelStart + 1, at);
    if (labelStart < cursor || label.length > 120 || /[\]\n]/.test(label)) {
      text += source.slice(cursor, at + LINK_MARK.length);
      cursor = at + LINK_MARK.length;
      continue;
    }
    let depth = 1;
    let end = -1;
    for (let j = at + 2; j < source.length; j += 1) {
      const ch = source[j];
      if (ch === '\n') break;
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end < 0) {
      text += source.slice(cursor, at + LINK_MARK.length);
      cursor = at + LINK_MARK.length;
      continue;
    }
    const token = keep(source.slice(at + 2, end), label);
    text += source.slice(cursor, labelStart) + (token ?? source.slice(labelStart, end + 1));
    cursor = end + 1;
  }

  // 2. A bare data: URI left lying in the prose.
  text = text.replace(/\bdata:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*,[^\s"'<>]{24,}/g, (uri: string) => {
    const token = keep(uri, '');
    return token ?? ' ';
  });

  return { text, files };
}
