'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildPreviewDoc } from '@/lib/preview';
import type { CodeFile } from '@/lib/codefiles';

/**
 * Full-screen preview of a code answer. The page runs in a sandboxed iframe
 * (scripts allowed, same-origin denied), so nothing it does can reach the app,
 * its cookies or its DOM.
 */
export default function PreviewModal({
  files,
  startName,
  onClose,
}: {
  files: CodeFile[];
  startName?: string;
  onClose: () => void;
}) {
  const doc = useMemo(() => buildPreviewDoc(files, startName), [files, startName]);
  const [error, setError] = useState<{ title: string; detail?: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data: any = event.data;
      if (!data || data.__rekoai !== 1) return;
      if (data.t === 'error') {
        setError({ title: 'حصل خطأ وانت بتشغّل الملف', detail: String(data.m || '').slice(0, 160) });
      }
      if (data.t === 'ready') {
        setReady(true);
        if (data.empty) setError({ title: 'الصفحة طلعت فاضية. يمكن الملف ناقص أو فيه غلط.' });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!doc) return;
    const timer = setTimeout(() => {
      if (!ready) setError({ title: 'الملف مش راضي يشتغل. اتأكد إن الكود كامل وجرّب تاني.' });
    }, 6000);
    return () => clearTimeout(timer);
  }, [doc, ready, nonce]);

  if (!doc) return null;

  return (
    <div className="preview-sheet" role="dialog" aria-modal="true" aria-label="معاينة الملف">
      <div className="preview-head">
        <span className="preview-tag">معاينة</span>
        <span className="preview-name" dir="ltr">
          {doc.name}
        </span>
        <button type="button" className="preview-close" onClick={onClose} aria-label="إغلاق المعاينة">
          إغلاق
        </button>
      </div>

      <div className="preview-stage">
        <iframe
          key={nonce}
          className="preview-frame"
          title={`معاينة ${doc.name}`}
          sandbox="allow-scripts allow-forms allow-modals allow-popups"
          srcDoc={doc.html}
        />
      </div>

      {error ? (
        <div className="preview-error" role="status">
          <span className="preview-error-text">
            <span className="preview-error-title">{error.title}</span>
            {error.detail ? (
              <span className="preview-error-detail" dir="ltr">
                {error.detail}
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setReady(false);
              setNonce((n) => n + 1);
            }}
          >
            حاول تاني
          </button>
        </div>
      ) : null}
    </div>
  );
}
