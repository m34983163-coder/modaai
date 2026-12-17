'use client';

import { XIcon } from './icons';
import type { UsageEntry } from '@/lib/usage';

/**
 * The study-model picker: the two names he chose, what each is for, and how
 * much of today's allowance is left. A model that has run out is shown locked
 * with the reason, and the other one stays selectable — nothing switches by
 * itself.
 */
export default function ModelSheet({
  open,
  choice,
  usage,
  loading,
  onPick,
  onClose,
}: {
  open: boolean;
  choice: string;
  usage: UsageEntry[] | null;
  loading?: boolean;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div className="sheet-layer" role="dialog" aria-modal="true" aria-label="اختيار الموديل">
      <button className="sheet-scrim" aria-label="إغلاق" onClick={onClose} />
      <div className="sheet">
        <header className="sheet-head">
          <div>
            <h2>الموديل</h2>
            <p>كل موديل له حصة يومية ليك لوحدك، وبتترجع كل يوم من أول يوم جديد.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق">
            <XIcon />
          </button>
        </header>

        <div className="sheet-body">
          {(usage || []).map((entry) => {
            const active = entry.id === choice;
            return (
              <button
                key={entry.id}
                type="button"
                className={`model-option ${active ? 'on' : ''} ${entry.locked ? 'locked' : ''}`}
                disabled={entry.locked}
                onClick={() => {
                  if (entry.locked) return;
                  onPick(entry.id);
                  onClose();
                }}
              >
                <span className="model-option-top">
                  <span className="model-option-name" dir="ltr">
                    {entry.label}
                  </span>
                  {active ? <span className="model-option-tag">المختار</span> : null}
                  <span className={`model-option-left ${entry.locked ? 'gone' : ''}`}>
                    {entry.locked
                      ? entry.reason === 'project'
                        ? 'خلص النهاردة لكل الناس'
                        : 'خلص النهاردة'
                      : `فاضل ${entry.left} سؤال النهاردة`}
                  </span>
                </span>
                <span className="model-option-hint">{entry.hint}</span>
                <span className="model-bar" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.max(2, Math.round((entry.left / Math.max(1, entry.share)) * 100))}%`,
                    }}
                  />
                </span>
                <span className="model-option-share">
                  {entry.locked && entry.reason === 'project'
                    ? `المشروع كله خلص النهاردة على الموديل ده · حصتك ${entry.share} سؤال`
                    : entry.locked && entry.reason === 'person'
                      ? `حصتك النهاردة ${entry.share} سؤال · استخدمتهم كلهم`
                      : entry.fallbackArmed && entry.primaryLeft === 0
                        ? `شغال على الاحتياطي المجاني · فاضل ${entry.fallbackLeft} سؤال النهاردة`
                        : `حصتك النهاردة ${entry.share} سؤال · المشروع فاضل فيه ${entry.projectLeft}`}
                </span>
              </button>
            );
          })}
          {!usage && loading ? <p className="model-loading">بجيب حصتك اليومية…</p> : null}
          {!usage && !loading ? <p className="model-loading">مش قادر أقرأ الحصة دلوقتي. جرّب تفتح الشاشة تاني.</p> : null}
          {usage && usage.some((entry) => entry.fallbackArmed) ? (
            <p className="model-fallback-line">
              فيه موديل احتياطي مجاني بيكمّل لما موديلات جوجل تخلص أو تبقى مشغولة: فاضل{' '}
              {usage[0].fallbackLeft} سؤال النهاردة للمشروع كله، ومكتوب «احتياطي» على أي رد جاي منه.
            </p>
          ) : null}
          <p className="model-note">وضع البرمجة شغال دايمًا بأقوى موديل، ومن غير حصة شخصية، بس بياخد من حصة المشروع.</p>
        </div>

        <div className="sheet-foot">
          <button type="button" className="btn-primary" onClick={onClose}>
            تمام
          </button>
        </div>
      </div>
    </div>
  );
}
