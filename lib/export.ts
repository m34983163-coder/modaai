// The PDF/PNG export header uses the app icon inlined as a data URI so
// html2canvas never has to fetch it (a missed fetch silently drops the logo).
const MARK_SRC =
  'data:image/png;base64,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';

const RACCOON = `<img src="${MARK_SRC}" width="46" height="46" alt="" style="display:block;width:46px;height:46px;border-radius:13px;" />`;

export type ExportMeta = { title: string; level: string; mode: string };

function escapeHtml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stamp(): string {
  const now = new Date();
  const date = now.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
  return date;
}

/**
 * html2canvas puts native list markers at the physical left edge, which looks
 * broken in an RTL document, so bullets and numbers are written inline instead.
 */
function prepareExportHtml(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(`<div id="export-root">${html}</div>`, 'text/html');
    const root = doc.getElementById('export-root');
    if (!root) return html;

    root.querySelectorAll('ol').forEach((ol) => {
      ol.classList.add('plain-list');
      let index = 1;
      Array.from(ol.children).forEach((child) => {
        if (child.tagName !== 'LI') return;
        const mark = doc.createElement('span');
        mark.className = 'li-mark';
        mark.textContent = `${index}.`;
        index += 1;
        child.insertBefore(mark, child.firstChild);
      });
    });

    root.querySelectorAll('ul').forEach((ul) => {
      ul.classList.add('plain-list');
      Array.from(ul.children).forEach((child) => {
        if (child.tagName !== 'LI') return;
        const mark = doc.createElement('span');
        mark.className = 'li-mark';
        mark.textContent = '•';
        child.insertBefore(mark, child.firstChild);
      });
    });

    return root.innerHTML;
  } catch {
    return html;
  }
}

export function buildExportNode(innerHtml: string, meta: ExportMeta): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'export-doc';
  wrap.setAttribute('dir', 'rtl');
  wrap.innerHTML = `
    <div class="export-inner">
      <header class="export-head">
        <div class="export-brand">
          <span class="export-mark">${RACCOON}</span>
          <span class="export-name">Reko<span class="export-ai">Ai</span></span>
        </div>
        <div class="export-meta">
          <div class="export-title">${escapeHtml(meta.title)}</div>
          <div class="export-sub">${escapeHtml(meta.level)} · ${escapeHtml(meta.mode)} · ${escapeHtml(stamp())}</div>
        </div>
      </header>
      <div class="export-body md">${prepareExportHtml(innerHtml)}</div>
      <footer class="export-foot">اتعمل بواسطة RekoAi · rekoai</footer>
    </div>`;
  return wrap;
}

async function capture(node: HTMLElement): Promise<HTMLCanvasElement> {
  const html2canvas = (await import('html2canvas')).default;
  return html2canvas(node, {
    backgroundColor: '#ffffff',
    scale: 2,
    useCORS: true,
    logging: false,
    windowWidth: 794,
  });
}

/** Finds a mostly-empty row near the ideal cut so a line is never sliced in half. */
function chooseCut(canvas: HTMLCanvasElement, ideal: number, window = 140): number {
  const ctx = canvas.getContext('2d');
  if (!ctx) return ideal;
  const from = Math.max(0, ideal - window);
  const to = Math.min(canvas.height, ideal + window);
  if (to - from < 4) return Math.min(ideal, canvas.height);
  let band: ImageData;
  try {
    band = ctx.getImageData(0, from, canvas.width, to - from);
  } catch {
    return ideal;
  }
  const w = canvas.width;
  const h = to - from;
  let bestRow = Math.min(ideal, canvas.height);
  let bestScore = Number.POSITIVE_INFINITY;
  for (let y = 0; y < h; y += 1) {
    let ink = 0;
    for (let x = 0; x < w; x += 6) {
      const idx = (y * w + x) * 4;
      if (band.data[idx] < 236 || band.data[idx + 1] < 236 || band.data[idx + 2] < 236) ink += 1;
    }
    const score = ink * 10 + Math.abs(from + y - ideal);
    if (score < bestScore) {
      bestScore = score;
      bestRow = from + y;
    }
  }
  return bestRow;
}

function sliceCanvas(canvas: HTMLCanvasElement, pageHeight: number): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  let top = 0;
  let guard = 0;
  while (top < canvas.height && guard < 40) {
    guard += 1;
    let bottom = Math.min(top + pageHeight, canvas.height);
    if (bottom < canvas.height) {
      bottom = chooseCut(canvas, bottom);
      if (bottom - top < 240) bottom = Math.min(top + pageHeight, canvas.height);
    }
    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = bottom - top;
    const ctx = slice.getContext('2d');
    if (!ctx) break;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, slice.width, slice.height);
    ctx.drawImage(canvas, 0, top, canvas.width, bottom - top, 0, 0, canvas.width, bottom - top);
    pages.push(slice);
    top = bottom;
  }
  return pages;
}

function stampPageNumbers(pages: HTMLCanvasElement[]) {
  pages.forEach((page, index) => {
    const ctx = page.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#8a8f9c';
    ctx.font = '22px "IBM Plex Sans Arabic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${index + 1} / ${pages.length}`, page.width / 2, page.height - 26);
  });
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}

function slug(value: string): string {
  return (value || 'rekoai')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .trim()
    .slice(0, 40)
    .replace(/\s+/g, '-');
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function withNode<T>(innerHtml: string, meta: ExportMeta, fn: (canvas: HTMLCanvasElement) => Promise<T>): Promise<T> {
  const node = buildExportNode(innerHtml, meta);
  node.style.position = 'fixed';
  node.style.top = '0';
  node.style.left = '-10000px';
  node.style.width = '794px';
  document.body.appendChild(node);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const canvas = await capture(node);
    return await fn(canvas);
  } finally {
    node.remove();
  }
}

export async function exportPdf(innerHtml: string, meta: ExportMeta): Promise<void> {
  await withNode(innerHtml, meta, async (canvas) => {
    const pageHeight = Math.round(canvas.width * (297 / 210));
    const pages = sliceCanvas(canvas, pageHeight);
    stampPageNumbers(pages);
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
    const width = pdf.internal.pageSize.getWidth();
    const height = pdf.internal.pageSize.getHeight();
    pages.forEach((page, index) => {
      if (index > 0) pdf.addPage();
      pdf.addImage(page.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, width, height);
    });
    pdf.save(`rekoai-${slug(meta.title)}-${today()}.pdf`);
  });
}

export async function exportImage(innerHtml: string, meta: ExportMeta): Promise<void> {
  await withNode(innerHtml, meta, async (canvas) => {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) download(blob, `rekoai-${slug(meta.title)}-${today()}.png`);
  });
}
