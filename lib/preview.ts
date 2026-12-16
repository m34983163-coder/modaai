import type { CodeFile } from './codefiles';

/**
 * Builds the document shown in the preview iframe: the answer's HTML with its
 * own style.css / script.js inlined, so a page written across three blocks runs
 * as one page without the app page ever executing any of it.
 */

export type PreviewDoc = { html: string; name: string };

const isHtml = (name: string) => /\.html?$/i.test(name);
const isCss = (name: string) => /\.css$/i.test(name);
const isJs = (name: string) => /\.m?js$/i.test(name);

export function hasWebPreview(files: CodeFile[]): boolean {
  return files.some((file) => isHtml(file.name));
}

/** Runs first inside the frame and reports errors or a blank page to the app. */
const HOOK = `<script>
(function () {
  function send(data) {
    try { parent.postMessage(Object.assign({ __rekoai: 1 }, data), '*'); } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    send({ t: 'error', m: (e && e.message) || 'خطأ في تشغيل الملف' });
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    send({ t: 'error', m: String((e && e.reason) || 'وعد مرفوض') });
  });
  window.addEventListener('load', function () {
    setTimeout(function () {
      var body = document.body;
      var text = body ? (body.innerText || '').replace(/\\s+/g, ' ').trim() : '';
      var child = body ? body.querySelector('*') : null;
      send({ t: 'ready', empty: !text && !child });
    }, 300);
  });
  send({ t: 'boot' });
})();
</script>`;

function sameName(file: CodeFile, ref: string): boolean {
  const clean = ref.replace(/^\.\//, '').replace(/^\//, '').split('?')[0].split('#')[0];
  if (!clean) return false;
  return file.name === clean || file.name.endsWith('/' + clean) || clean.endsWith(file.name);
}

export function buildPreviewDoc(files: CodeFile[], startName?: string): PreviewDoc | null {
  const html =
    files.find((file) => file.name === startName && isHtml(file.name)) ||
    files.find((file) => isHtml(file.name));
  if (!html) return null;

  const css = files.filter((file) => isCss(file.name));
  const js = files.filter((file) => isJs(file.name));
  const used = new Set<string>();

  let doc = html.content || '';

  doc = doc.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/stylesheet/i.test(tag)) return tag;
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) return tag;
    const match = css.find((file) => sameName(file, href));
    if (!match) return tag;
    used.add(match.name);
    return `<style data-file="${match.name}">\n${match.content}\n</style>`;
  });

  doc = doc.replace(/<script\b([^>]*)><\/script>/gi, (tag, attrs: string) => {
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (!src) return tag;
    const match = js.find((file) => sameName(file, src));
    if (!match) return tag;
    used.add(match.name);
    return `<script data-file="${match.name}">\n${match.content}\n</script>`;
  });

  const extraCss = css
    .filter((file) => !used.has(file.name))
    .map((file) => `<style data-file="${file.name}">\n${file.content}\n</style>`)
    .join('\n');
  const extraJs = js
    .filter((file) => !used.has(file.name))
    .map((file) => `<script data-file="${file.name}">\n${file.content}\n</script>`)
    .join('\n');

  // The hook goes first so it catches whatever the page throws afterwards.
  if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (tag) => `${tag}\n${HOOK}`);
  else doc = `${HOOK}\n${doc}`;

  if (extraCss) {
    if (/<\/head>/i.test(doc)) doc = doc.replace(/<\/head>/i, `${extraCss}\n</head>`);
    else doc = `${extraCss}\n${doc}`;
  }

  if (extraJs) {
    if (/<\/body>/i.test(doc)) doc = doc.replace(/<\/body>/i, `${extraJs}\n</body>`);
    else doc = `${doc}\n${extraJs}`;
  }

  return { html: doc, name: html.name };
}
