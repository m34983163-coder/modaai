const RACCOON = `<svg viewBox="0 0 64 64" width="46" height="46" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="eg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#8b7bff"/><stop offset="0.5" stop-color="#6f8dff"/><stop offset="1" stop-color="#35d6c4"/>
  </linearGradient></defs>
  <rect width="64" height="64" rx="18" fill="url(#eg)"/>
  <circle cx="17" cy="22.5" r="7.2" fill="#1B1730"/><circle cx="47" cy="22.5" r="7.2" fill="#1B1730"/>
  <circle cx="17" cy="22.5" r="3" fill="#B7AED4"/><circle cx="47" cy="22.5" r="3" fill="#B7AED4"/>
  <ellipse cx="32" cy="36.5" rx="19" ry="16.2" fill="#F3EFFA"/>
  <path d="M32 20.5h3.2l-1 8.4h-4.4z" fill="#1B1730"/>
  <path d="M12.8 33.4c4.2-6.8 34.2-6.8 38.4 0-4.2 6.6-34.2 6.6-38.4 0z" fill="#1B1730"/>
  <circle cx="23.4" cy="32.6" r="3.3" fill="#F3EFFA"/><circle cx="23.7" cy="32.9" r="1.7" fill="#1B1730"/>
  <circle cx="40.6" cy="32.6" r="3.3" fill="#F3EFFA"/><circle cx="40.3" cy="32.9" r="1.7" fill="#1B1730"/>
  <ellipse cx="32" cy="46" rx="9.2" ry="6.6" fill="#FFFFFF"/>
  <path d="M32 43.1l3 3h-6z" fill="#1B1730"/>
  <path d="M32 46.2v1.5" stroke="#1B1730" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M31.4 47.7c-.9 1-2.2 1-3 0M32.6 47.7c.9 1 2.2 1 3 0" stroke="#1B1730" stroke-width="1.3" stroke-linecap="round" fill="none"/>
</svg>`;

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
