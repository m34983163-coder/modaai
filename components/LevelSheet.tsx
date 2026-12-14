'use client';

import { useEffect, useState } from 'react';
import { LEVELS, TRACKS, getLevel } from '@/lib/curriculum';
import { CheckIcon, XIcon } from './icons';

export default function LevelSheet({
  open,
  levelId,
  trackId,
  onClose,
  onSave,
}: {
  open: boolean;
  levelId: string;
  trackId: string | null;
  onClose: () => void;
  onSave: (levelId: string, trackId: string | null) => void;
}) {
  const [draftLevel, setDraftLevel] = useState(levelId);
  const [draftTrack, setDraftTrack] = useState<string | null>(trackId);

  useEffect(() => {
    if (open) {
      setDraftLevel(levelId);
      setDraftTrack(trackId);
    }
  }, [open, levelId, trackId]);

  if (!open) return null;

  const level = getLevel(draftLevel);
  const ready = !level.needsTrack || !!draftTrack;

  return (
    <div className="sheet-layer" role="dialog" aria-modal="true">
      <button className="sheet-scrim" aria-label="إغلاق" onClick={onClose} />
      <div className="sheet">
        <header className="sheet-head">
          <div>
            <h2>مرحلتك الدراسية</h2>
            <p>الردود بتتظبط على منهج المرحلة اللي تختارها.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق">
            <XIcon />
          </button>
        </header>

        <div className="sheet-body">
          <div className="sheet-group">
            <span className="sheet-label">المرحلة</span>
            {LEVELS.map((item) => {
              const active = item.id === draftLevel;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`pick ${active ? 'pick-active' : ''}`}
                  onClick={() => {
                    setDraftLevel(item.id);
                    if (!item.needsTrack) setDraftTrack(null);
                  }}
                >
                  <span className="pick-main">
                    <span className="pick-title">{item.name}</span>
                    <span className="pick-sub">{item.blurb}</span>
                  </span>
                  {active ? <CheckIcon width={18} height={18} /> : null}
                </button>
              );
            })}
          </div>

          {level.needsTrack ? (
            <div className="sheet-group">
              <span className="sheet-label">المسار</span>
              {TRACKS.map((track) => {
                const active = track.id === draftTrack;
                return (
                  <button
                    key={track.id}
                    type="button"
                    className={`pick ${active ? 'pick-active' : ''}`}
                    onClick={() => setDraftTrack(track.id)}
                  >
                    <span className="pick-main">
                      <span className="pick-title">{track.name}</span>
                      <span className="pick-sub">
                        {draftLevel === 'b3' ? track.b3 : track.b2}
                      </span>
                    </span>
                    {active ? <CheckIcon width={18} height={18} /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <footer className="sheet-foot">
          <button
            type="button"
            className="btn-primary"
            disabled={!ready}
            onClick={() => {
              onSave(draftLevel, level.needsTrack ? draftTrack : null);
              onClose();
            }}
          >
            حفظ
          </button>
        </footer>
      </div>
    </div>
  );
}
