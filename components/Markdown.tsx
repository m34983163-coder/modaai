'use client';

import React, { useState } from 'react';
import { highlightCode } from '@/lib/highlight';
import {
  downloadAll,
  downloadFile,
  inferFileName,
  uniqueName,
  type CodeFile,
} from '@/lib/codefiles';
import { extractDataFiles } from '@/lib/datafiles';

const MATH_CHARS =
  'A-Za-z0-9\u00B2\u00B3\u207F\u2070-\u2079\u2080-\u2089\u2032\u03C0\u221A\u2211\u222B\u221E\'()\\[\\].,\\s=+\\-\u00D7\u00F7*/^<>\u2264\u2265\u00B7';
const OPS = '=+\\-\u00D7\u00F7*/^<>\u2264\u2265\u00B7\u221A';
const mathRe = new RegExp(`[A-Za-z][${MATH_CHARS}]*[${OPS}][${MATH_CHARS}]*`, 'g');

/** Isolates Latin/math runs so RTL text cannot mirror an equation. */
function plainNodes(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  if (!text) return out;
  mathRe.lastIndex = 0;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = mathRe.exec(text)) !== null) {
    const run = match[0];
    const trimmed = run.replace(/[\s.,]+$/, '');
    if (trimmed.length < 3) continue;
    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(<bdi key={`${keyBase}-m${i++}`}>{trimmed}</bdi>);
    last = match.index + trimmed.length;
    mathRe.lastIndex = last;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type InlineCtx = {
  /** Files pulled out of data: URIs in the answer, indexed by `reko-file:N`. */
  dataFiles: CodeFile[];
  onPreview?: (files: CodeFile[], name: string) => void;
  live?: boolean;
};

/**
 * A file the answer tried to hand over as a data: URI. It is shown as a file
 * with the same تنزيل / معاينة buttons a code block gets, so the student never
 * sees a wall of base64.
 */
function FileChip({ file, ctx }: { file: CodeFile; ctx: InlineCtx }) {
  const isHtml = /\.html?$/i.test(file.name);
  return (
    <span className="file-chip">
      <span className="file-chip-name" dir="ltr">
        {file.name}
      </span>
      {ctx.live ? (
        <span className="file-chip-note">بيتجهّز…</span>
      ) : (
        <>
          <button type="button" className="code-dl" onClick={() => downloadFile(file)}>
            <DownloadIcon />
            تنزيل
          </button>
          {ctx.onPreview && isHtml ? (
            <button
              type="button"
              className="code-run"
              onClick={() => ctx.onPreview?.(ctx.dataFiles, file.name)}
            >
              <PlayIcon />
              معاينة
            </button>
          ) : null}
        </>
      )}
    </span>
  );
}

function renderInline(text: string, keyBase: string, ctx?: InlineCtx): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/[^)\s]+|reko-file:\d+)\)|\*[^*\n]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(...plainNodes(text.slice(last, match.index), `${keyBase}-p${i}`));
    const token = match[0];
    const key = `${keyBase}-i${i++}`;
    if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('[')) {
      const fileRef = /^\[([^\]]+)\]\(reko-file:(\d+)\)$/.exec(token);
      const file = fileRef && ctx ? ctx.dataFiles[Number(fileRef[2])] : undefined;
      if (fileRef && ctx) {
        if (file) {
          nodes.push(<FileChip key={key} file={file} ctx={ctx} />);
        } else {
          nodes.push(...plainNodes(fileRef[1], `${keyBase}-t${i}`));
        }
      } else {
        const m = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
        if (m) {
          nodes.push(
            <a key={key} href={m[2]} target="_blank" rel="noreferrer noopener">
              {m[1]}
            </a>,
          );
        } else {
          nodes.push(...plainNodes(token, `${keyBase}-t${i}`));
        }
      }
    } else if (token.startsWith('*')) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else {
      nodes.push(...plainNodes(token, `${keyBase}-x${i}`));
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(...plainNodes(text.slice(last), `${keyBase}-e`));
  return nodes;
}

function DownloadIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.5v11" />
      <path d="M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4.5 19.5h15" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.2c0-.9 1-1.5 1.8-1l9 6.8c.6.5.6 1.5 0 2l-9 6.8c-.8.5-1.8-.1-1.8-1z" />
    </svg>
  );
}

function CodeBlock({
  code,
  lang,
  name,
  live,
  onPreview,
}: {
  code: string;
  lang: string;
  name: string;
  live?: boolean;
  onPreview?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const label = (lang || 'code').toLowerCase().split(/[\s:={]/)[0] || 'code';
  const html = highlightCode(code, lang);

  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang">{label}</span>
        <span className="code-file" dir="ltr">
          {name}
        </span>
        <span className="code-tools">
          {onPreview && !live ? (
            <button type="button" className="code-run" onClick={onPreview}>
              <PlayIcon />
              معاينة
            </button>
          ) : null}
          {live ? null : (
            <button
              type="button"
              className="code-dl"
              onClick={() => {
                downloadFile({ name, content: code });
                setSaved(true);
                setTimeout(() => setSaved(false), 1800);
              }}
            >
              <DownloadIcon />
              {saved ? 'اتنزّل' : 'تنزيل'}
            </button>
          )}
          <button
            type="button"
            className="code-copy"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              } catch {
                /* clipboard blocked */
              }
            }}
          >
            {copied ? 'اتنسخ ✓' : 'نسخ'}
          </button>
        </span>
      </div>
      <pre>
        <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}

export default function Markdown({
  text,
  id,
  live,
  onPreview,
}: {
  text: string;
  id?: string;
  /** The answer is still streaming: files are not complete yet. */
  live?: boolean;
  /** Opens the in-app preview for a web file (html/css/js). */
  onPreview?: (files: CodeFile[], name: string) => void;
}) {
  const extracted = extractDataFiles(text || '');
  const lines = extracted.text.replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  const files: CodeFile[] = [];
  const usedNames = new Set<string>();
  const dataFiles: CodeFile[] = extracted.files.map((file) => ({
    ...file,
    name: uniqueName(file.name, usedNames),
  }));
  const ctx: InlineCtx = { dataFiles, onPreview, live };
  let i = 0;
  let key = 0;

  const flushList = (items: string[], ordered: boolean) => {
    if (!items.length) return;
    const Tag = ordered ? 'ol' : 'ul';
    blocks.push(
      React.createElement(
        Tag,
        { key: `l${key++}` },
        items.map((item, idx) => <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`, ctx)}</li>),
      ),
    );
  };

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      const info = line.trim().replace(/^```/, '').trim();
      i += 1;
      const code: string[] = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        code.push(lines[i]);
        i += 1;
      }
      // No closing fence yet: the block is still being written, so it is not a
      // file the user can take away, and it stays out of the zip.
      const closed = i < lines.length;
      i += 1;
      const content = code.join('\n');
      const name = uniqueName(inferFileName(info, content, info), usedNames);
      if (closed) files.push({ name, content });
      const isHtml = /\.html?$/i.test(name);
      blocks.push(
        <CodeBlock
          key={`c${key++}`}
          code={content}
          lang={info}
          name={name}
          live={live || !closed}
          onPreview={
            onPreview && isHtml && closed ? () => onPreview(files, name) : undefined
          }
        />,
      );
      continue;
    }

    // Models often write a section title as a line of bold text on its own.
    // Rendering it as a heading keeps the answer readable instead of a wall of
    // paragraphs that all look the same.
    const boldLine = /^\s*\*\*([^*]+?)\*\*\s*:?\s*$/.exec(line);
    if (boldLine) {
      blocks.push(<h4 key={`b${key++}`}>{renderInline(boldLine[1], `b${key}`, ctx)}</h4>);
      i += 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 5);
      blocks.push(
        React.createElement(`h${level}`, { key: `h${key++}` }, renderInline(heading[2], `h${key}`, ctx)),
      );
      i += 1;
      continue;
    }

    if (/^\s*([-*•])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*•])\s+/, ''));
        i += 1;
      }
      flushList(items, false);
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      flushList(items, true);
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(<blockquote key={`q${key++}`}>{renderInline(quote.join(' '), `q${key}`, ctx)}</blockquote>);
      continue;
    }

    if (/^\s*(-{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={`r${key++}`} />);
      i += 1;
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*([-*•])\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(<p key={`t${key++}`}>{renderInline(para.join('\n'), `t${key}`, ctx)}</p>);
  }

  files.push(...dataFiles);
  const many = files.length > 1;

  return (
    <div className="md" id={id}>
      {blocks}
      {many ? (
        <div className="dl-all">
          <span className="dl-all-text">
            {files.length === 2 ? 'ملفين جاهزين للتنزيل' : `${files.length} ملفات جاهزة للتنزيل`}
          </span>
          <span className="dl-all-actions">
            {onPreview && files.some((file) => /\.html?$/i.test(file.name)) ? (
              <button type="button" className="dl-all-run" onClick={() => onPreview(files, '')}>
                <PlayIcon />
                معاينة
              </button>
            ) : null}
            <button type="button" className="dl-all-btn" onClick={() => downloadAll(files)}>
              <DownloadIcon />
              تنزيل الكل
            </button>
          </span>
        </div>
      ) : null}
    </div>
  );
}
