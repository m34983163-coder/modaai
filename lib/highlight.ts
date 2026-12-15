import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dart from 'highlight.js/lib/languages/dart';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const LANGS: Record<string, any> = {
  bash,
  cpp,
  csharp,
  css,
  dart,
  go,
  java,
  javascript,
  json,
  kotlin,
  php,
  python,
  ruby,
  rust,
  sql,
  swift,
  typescript,
  xml,
  yaml,
};

for (const [name, def] of Object.entries(LANGS)) hljs.registerLanguage(name, def);

const ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  python3: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  html: 'xml',
  htm: 'xml',
  svg: 'xml',
  cs: 'csharp',
  'c#': 'csharp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  yml: 'yaml',
  rs: 'rust',
  kt: 'kotlin',
  rb: 'ruby',
  mysql: 'sql',
  postgres: 'sql',
  psql: 'sql',
  jsonc: 'json',
};

export function normalizeLang(lang?: string): string | null {
  const raw = (lang || '').trim().toLowerCase().split(/[\s,{]/)[0];
  if (!raw) return null;
  const resolved = ALIASES[raw] || raw;
  return LANGS[resolved] ? resolved : null;
}

export function highlightCode(code: string, lang?: string): string {
  const resolved = normalizeLang(lang);
  try {
    if (resolved) {
      return hljs.highlight(code, { language: resolved, ignoreIllegals: true }).value;
    }
    return hljs.highlightAuto(code, Object.keys(LANGS)).value;
  } catch {
    return code
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}
