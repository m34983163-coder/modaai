import { buildZip } from './zip';

/**
 * Turns a fenced code block into a real file the phone can download:
 * a sensible name, a matching MIME type, and a save that works from a tap on
 * Android Chrome (blob URL + download attribute).
 */

export type CodeFile = { name: string; content: string };

const BY_LANG: Record<string, string> = {
  html: 'index.html',
  htm: 'index.html',
  css: 'style.css',
  scss: 'style.scss',
  sass: 'style.scss',
  less: 'style.less',
  js: 'script.js',
  javascript: 'script.js',
  mjs: 'script.js',
  jsx: 'App.jsx',
  ts: 'script.ts',
  typescript: 'script.ts',
  tsx: 'App.tsx',
  json: 'data.json',
  py: 'main.py',
  python: 'main.py',
  java: 'Main.java',
  c: 'main.c',
  h: 'main.h',
  cpp: 'main.cpp',
  cxx: 'main.cpp',
  cs: 'Program.cs',
  csharp: 'Program.cs',
  php: 'index.php',
  rb: 'main.rb',
  ruby: 'main.rb',
  go: 'main.go',
  rs: 'main.rs',
  rust: 'main.rs',
  swift: 'main.swift',
  kt: 'main.kt',
  kotlin: 'main.kt',
  dart: 'main.dart',
  sql: 'query.sql',
  sh: 'script.sh',
  bash: 'script.sh',
  shell: 'script.sh',
  zsh: 'script.sh',
  yml: 'config.yml',
  yaml: 'config.yml',
  xml: 'document.xml',
  svg: 'image.svg',
  md: 'notes.md',
  markdown: 'notes.md',
  txt: 'notes.txt',
  text: 'notes.txt',
  env: '.env',
  ini: 'config.ini',
  toml: 'config.toml',
};

const MIME: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  scss: 'text/x-scss',
  less: 'text/x-less',
  js: 'text/javascript',
  mjs: 'text/javascript',
  jsx: 'text/javascript',
  ts: 'text/typescript',
  tsx: 'text/typescript',
  json: 'application/json',
  py: 'text/x-python',
  java: 'text/x-java-source',
  c: 'text/x-c',
  h: 'text/x-c',
  cpp: 'text/x-c++',
  cs: 'text/x-csharp',
  php: 'application/x-httpd-php',
  rb: 'text/x-ruby',
  go: 'text/x-go',
  rs: 'text/x-rust',
  swift: 'text/x-swift',
  kt: 'text/x-kotlin',
  dart: 'application/dart',
  sql: 'application/sql',
  sh: 'application/x-sh',
  yml: 'text/yaml',
  yaml: 'text/yaml',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  md: 'text/markdown',
  txt: 'text/plain',
  ini: 'text/plain',
  toml: 'text/plain',
};

const KNOWN_EXT =
  'html|htm|css|scss|sass|less|js|mjs|jsx|ts|tsx|json|py|java|c|cpp|h|cs|php|rb|go|rs|swift|kt|dart|sql|sh|bash|yml|yaml|xml|svg|md|txt|env|ini|toml';

const FILE_RE = new RegExp(`[\\w./-]+\\.(?:${KNOWN_EXT})\\b`, 'i');

/** Keeps a name safe for Android's Downloads folder and for the zip. */
export function cleanName(raw: string): string {
  const name = (raw || '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^\.\//, '')
    .split(/[\\/]+/)
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/')
    .replace(/[\\:*?"<>|\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return name.replace(/^[-.]+/, '') || 'code.txt';
}

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function mimeFor(name: string): string {
  return MIME[extOf(name)] || 'text/plain';
}

/**
 * The name comes from the fence itself when the model wrote one
 * (```html title="index.html", ```html index.html, or a first-line comment),
 * otherwise from the language.
 */
export function inferFileName(info: string, code: string, lang: string): string {
  const fence = (info || '').trim();

  const attr = /(?:title|filename|file|name)\s*=\s*["']?([^"'\s]+)["']?/i.exec(fence);
  if (attr && FILE_RE.test(attr[1])) return cleanName(attr[1]);

  const bare = FILE_RE.exec(fence);
  if (bare) return cleanName(bare[0]);

  const head = (code || '').split('\n').slice(0, 3).join('\n');
  const commented = /(?:<!--|\/\/|\/\*|#|--|;)\s*([\w./-]+\.[a-z0-9]{1,6})\s*(?:-->|\*\/)?/i.exec(head);
  if (commented && FILE_RE.test(commented[1])) return cleanName(commented[1]);

  const key = (lang || '')
    .toLowerCase()
    .split(/[\s:={]/)[0]
    .trim();
  if (BY_LANG[key]) return BY_LANG[key];
  return key ? `code.${key}` : 'code.txt';
}

/** index.html, index-2.html, index-3.html ... inside one answer. */
export function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let n = 2;
  let candidate = `${base}-${n}${ext}`;
  while (used.has(candidate)) {
    n += 1;
    candidate = `${base}-${n}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

/** Saves a blob through a link tap, which is what Android Chrome downloads. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 20000);
}

export function downloadFile(file: CodeFile): void {
  saveBlob(new Blob([file.content], { type: `${mimeFor(file.name)};charset=utf-8` }), file.name);
}

export function downloadAll(files: CodeFile[], zipName = 'rekoai-code.zip'): void {
  if (files.length === 1) {
    downloadFile(files[0]);
    return;
  }
  saveBlob(buildZip(files.map((file) => ({ name: file.name, content: file.content }))), zipName);
}
