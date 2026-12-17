'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Logo, SparkIcon } from './icons';
import SupportCard from './SupportCard';
import { applyLevel, makeUserId, readProfile, writeProfile } from '@/lib/profile';
import { LEVELS, TRACKS, getLevel } from '@/lib/curriculum';

const AGE_MIN = 10;
const AGE_MAX = 45;

export default function Login() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [levelId, setLevelId] = useState('');
  const [trackId, setTrackId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** True when this screen was opened from a shared invite link. */
  const [fromLink, setFromLink] = useState(false);

  // ?invite=<code> is what a shared link carries: fill the code in so the
  // person only types their name, age and year.
  useEffect(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('invite') || '';
      if (code.trim()) {
        setCode(code.trim());
        setFromLink(true);
      }
    } catch {
      /* no query string */
    }
  }, []);

  // A phone that signed up before remembers what it was told: show it again
  // instead of asking a returning student to retype everything.
  useEffect(() => {
    const saved = readProfile();
    if (!saved) return;
    if (saved.name) setName(saved.name);
    if (saved.age) setAge(String(saved.age));
    if (saved.levelId) setLevelId(saved.levelId);
    if (saved.trackId) setTrackId(saved.trackId);
  }, []);

  const level = levelId ? getLevel(levelId) : null;
  const needsTrack = !!level?.needsTrack;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;

    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      setError('اكتب اسمك الأول.');
      return;
    }
    const ageNumber = Number(age.trim());
    if (!Number.isFinite(ageNumber) || Math.round(ageNumber) !== ageNumber || ageNumber < AGE_MIN || ageNumber > AGE_MAX) {
      setError(`اكتب سنك بالأرقام، بين ${AGE_MIN} و${AGE_MAX}.`);
      return;
    }
    if (!levelId) {
      setError('اختار سنتك الدراسية.');
      return;
    }
    if (needsTrack && !trackId) {
      setError('اختار المسار بتاعك.');
      return;
    }

    const value = code.trim();
    if (!value) {
      setError('اكتب رمز الدعوة.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const userId = readProfile()?.userId || makeUserId();
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: value, userId }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        // Kept on this device only, after the server accepted the invite. The
        // school year goes where the app keeps the level, so the curriculum
        // follows it.
        writeProfile({ name: cleanName, age: ageNumber, levelId, trackId: needsTrack ? trackId : null, userId });
        applyLevel(levelId, needsTrack ? trackId : null);
        // Coming from a link, go to a clean URL with a real navigation: the
        // spent code leaves the address bar, and the fresh page is rendered
        // with the new session cookie.
        if (fromLink) {
          window.location.replace('/');
          return;
        }
        router.refresh();
        return;
      }
      setError(data?.message || 'مش عارف أتحقق من الرمز دلوقتي. جرّب تاني.');
    } catch {
      setError('النت واقع. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-glow login-glow-a" aria-hidden />
      <div className="login-glow login-glow-b" aria-hidden />
      <section className="login-card">
        <div className="login-brand">
          <Logo size={54} />
          <h1 className="wordmark">
            Reko<span>Ai</span>
          </h1>
          <p className="login-tag">مساعدك الدراسي للثانوي والبكالوريا</p>
        </div>

        {fromLink ? (
          <p className="login-invite-note">وصلتك دعوة من صاحبك. اكتب اسمك وسنك وسنتك الدراسية وهتدخل على طول.</p>
        ) : null}

        <form onSubmit={submit} className="login-form">
          <div className="login-row">
            <div className="login-field">
              <label htmlFor="name">الاسم</label>
              <input
                id="name"
                className="login-input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError('');
                }}
                placeholder="اسمك"
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy}
              />
            </div>
            <div className="login-field age">
              <label htmlFor="age">السن</label>
              <input
                id="age"
                className="login-input"
                value={age}
                onChange={(e) => {
                  setAge(e.target.value.replace(/[^\d]/g, '').slice(0, 2));
                  if (error) setError('');
                }}
                placeholder="17"
                dir="ltr"
                inputMode="numeric"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy}
              />
            </div>
          </div>

          <label htmlFor="year">السنة الدراسية</label>
          <select
            id="year"
            className="login-input login-select"
            value={levelId}
            onChange={(e) => {
              setLevelId(e.target.value);
              setTrackId('');
              if (error) setError('');
            }}
            disabled={busy}
          >
            <option value="">اختار سنتك الدراسية</option>
            {LEVELS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>

          {needsTrack ? (
            <>
              <label htmlFor="track">المسار</label>
              <select
                id="track"
                className="login-input login-select"
                value={trackId}
                onChange={(e) => {
                  setTrackId(e.target.value);
                  if (error) setError('');
                }}
                disabled={busy}
              >
                <option value="">اختار مسارك</option>
                {TRACKS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </>
          ) : null}

          <label htmlFor="invite">رمز الدعوة</label>
          <input
            id="invite"
            className="login-input"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (error) setError('');
            }}
            placeholder="اكتب الرمز هنا"
            dir="ltr"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            disabled={busy}
          />
          {error ? <p className="login-error">{error}</p> : null}
          <button type="submit" className="login-btn" disabled={busy}>
            {busy ? 'بيتحقق…' : 'دخول'}
          </button>
        </form>

        <ul className="login-points">
          <li>
            <SparkIcon width={15} height={15} /> ردود على منهج سنتك الدراسية
          </li>
          <li>
            <SparkIcon width={15} height={15} /> ارفع مذكرتك واسأل عليها
          </li>
          <li>
            <SparkIcon width={15} height={15} /> بياناتك ومحادثاتك على الجهاز ده بس
          </li>
        </ul>
      </section>
      <p className="login-foot">الدخول برمز دعوة بس. لو الرمز ضاع، اطلبه من صاحب الدعوة.</p>
      <div className="login-support">
        <SupportCard />
      </div>
    </main>
  );
}
