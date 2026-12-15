'use client';

import React, { useState } from 'react';
import { highlightCode } from '@/lib/highlight';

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

function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/[^)\s]+)\)|\*[^*\n]+\*)/g;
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

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const label = (lang || 'code').toLowerCase();
  const html = highlightCode(code, lang);

  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang">{label}</span>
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
      </div>
      <pre>
        <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}

export default function Markdown({ text, id }: { text: string; id?: string }) {
  const lines = (text || '').replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  const flushList = (items: string[], ordered: boolean) => {
    if (!items.length) return;
    const Tag = ordered ? 'ol' : 'ul';
    blocks.push(
      React.createElement(
        Tag,
        { key: `l${key++}` },
        items.map((item, idx) => <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`)}</li>),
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
      i += 1;
      blocks.push(<CodeBlock key={`c${key++}`} code={code.join('\n')} lang={info} />);
      continue;
    }

    // Models often write a section title as a line of bold text on its own.
    // Rendering it as a heading keeps the answer readable instead of a wall of
    // paragraphs that all look the same.
    const boldLine = /^\s*\*\*([^*]+?)\*\*\s*:?\s*$/.exec(line);
    if (boldLine) {
      blocks.push(<h4 key={`b${key++}`}>{renderInline(boldLine[1], `b${key}`)}</h4>);
      i += 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 5);
      blocks.push(
        React.createElement(`h${level}`, { key: `h${key++}` }, renderInline(heading[2], `h${key}`)),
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
      blocks.push(<blockquote key={`q${key++}`}>{renderInline(quote.join(' '), `q${key}`)}</blockquote>);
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
    blocks.push(<p key={`t${key++}`}>{renderInline(para.join('\n'), `t${key}`)}</p>);
  }

  return (
    <div className="md" id={id}>
      {blocks}
    </div>
  );
}
