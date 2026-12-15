'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Logo, SparkIcon } from './icons';
import SupportCard from './SupportCard';

export default function Login() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const value = code.trim();
    if (!value) {
      setError('اكتب رمز الدعوة الأول.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: value }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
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

        <form onSubmit={submit} className="login-form">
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
            <SparkIcon width={15} height={15} /> ردود على منهج مرحلتك
          </li>
          <li>
            <SparkIcon width={15} height={15} /> ارفع مذكرتك واسأل عليها
          </li>
          <li>
            <SparkIcon width={15} height={15} /> محادثاتك محفوظة على جهازك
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
