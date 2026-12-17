'use client';

import { useState } from 'react';
import Mascot from './Mascot';
import {
  ArrowIcon,
  ChatIcon,
  ClipboardIcon,
  CrownIcon,
  LockIcon,
  Logo,
  OpenBookIcon,
  PlaneIcon,
  SearchDocIcon,
  SparkIcon,
  UploadIcon,
} from './icons';
import type { Conversation } from '@/lib/types';

/** The four shortcuts on the home screen. Three ask something; one uploads. */
const CARDS = [
  {
    key: 'solve',
    title: 'حل المسائل',
    sub: 'احصل على الحلول بشرح مفصل',
    tone: 'blue',
    mode: 'chat',
    text: 'عندي مسألة مش عارف أحلها، عايز الحل خطوة بخطوة وسبب كل خطوة.',
  },
  {
    key: 'explain',
    title: 'شرح الدروس',
    sub: 'افهم دروسك بشكل بسيط',
    tone: 'violet',
    mode: 'chat',
    text: 'اشرحلي الدرس اللي عندي بأبسط طريقة، ومعاه مثال محلول من أوله لآخره.',
  },
  {
    key: 'review',
    title: 'مراجعة المنهج',
    sub: 'راجع كل اللي تحتاجه قبل الامتحان',
    tone: 'gold',
    mode: 'plan',
    text: 'اعملي مراجعة على المنهج قبل الامتحان: أهم النقط، والأسئلة المتوقعة، وخطة على أيام.',
  },
  {
    key: 'upload',
    title: 'رفع المذكرات',
    sub: 'اسأل عن أي ملف أو مذكرة',
    tone: 'teal',
    mode: 'upload',
    text: '',
  },
];

function cardIcon(key: string) {
  if (key === 'solve') return <SearchDocIcon width={21} height={21} />;
  if (key === 'explain') return <OpenBookIcon width={21} height={21} />;
  if (key === 'review') return <ClipboardIcon width={21} height={21} />;
  return <UploadIcon width={21} height={21} />;
}

function ago(ts: number): string {
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return 'دلوقتي';
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'امبارح';
  if (days < 30) return `منذ ${days} يوم`;
  return new Date(ts).toLocaleDateString('ar-EG');
}

export default function Home({
  name,
  levelName,
  trackName,
  convos,
  unlocked,
  codingActive,
  onAsk,
  onCard,
  onUpload,
  onOpenConvo,
  onSeeAll,
  onSettings,
  onPremium,
  onLock,
}: {
  name?: string;
  levelName: string;
  trackName?: string | null;
  convos: Conversation[];
  unlocked: boolean;
  codingActive: boolean;
  onAsk: (text: string) => void;
  onCard: (mode: string, text: string) => void;
  onUpload: () => void;
  onOpenConvo: (id: string) => void;
  onSeeAll: () => void;
  onSettings: () => void;
  onPremium: () => void;
  onLock: () => void;
}) {
  const [ask, setAsk] = useState('');

  const recent = [...convos]
    .filter((c) => c.messages.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 3);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = ask.trim();
    if (!value) return;
    setAsk('');
    onAsk(value);
  }

  return (
    <div className="home">
      <header className="home-top">
        <button className="home-avatar" onClick={onSettings} aria-label="الإعدادات">
          <span>{name ? name.trim().charAt(0) : 'ر'}</span>
          <span className="home-avatar-crown" aria-hidden="true">
            <CrownIcon width={11} height={11} />
          </span>
        </button>
        <div className="home-brand">
          <Logo size={34} />
          <span className="wordmark small">
            Reko<span>Ai</span>
          </span>
          <span className="home-tag">مساعدك الذكي في الدراسة</span>
        </div>
      </header>

      <div className="home-scroll">
        <section className="hero">
          <div className="hero-art">
            <Mascot size={128} />
          </div>
          <div className="hero-bubble">
            <p className="hero-hi">{name ? `أهلاً يا ${name}` : 'مرحباً بك في'}</p>
            <p className="hero-name">
              Reko<span>Ai</span>
            </p>
            <p className="hero-line">جاهز لمساعدتك في فهم دروسك وحل مسائلك بكل سهولة</p>
            <p className="hero-meta">
              {levelName}
              {trackName ? ` · ${trackName.replace('مسار ', '')}` : ''}
            </p>
          </div>
        </section>

        <form className="ask" onSubmit={submit}>
          <SparkIcon width={18} height={18} className="ask-spark" />
          <input
            className="ask-input"
            value={ask}
            onChange={(e) => setAsk(e.target.value)}
            placeholder="اكتب سؤالك هنا…"
            aria-label="اكتب سؤالك"
          />
          <button type="submit" className="ask-send" disabled={!ask.trim()} aria-label="إرسال السؤال">
            <PlaneIcon width={18} height={18} />
          </button>
        </form>

        <div className="features">
          {CARDS.map((card) => (
            <button
              key={card.key}
              className={`feature tone-${card.tone}`}
              onClick={() => (card.mode === 'upload' ? onUpload() : onCard(card.mode, card.text))}
            >
              <span className="feature-icon">{cardIcon(card.key)}</span>
              <span className="feature-text">
                <span className="feature-title">{card.title}</span>
                <span className="feature-sub">{card.sub}</span>
              </span>
              <span className="feature-go" aria-hidden="true">
                <ArrowIcon width={15} height={15} />
              </span>
            </button>
          ))}
        </div>

        <section className={`premium ${unlocked ? 'is-open' : ''}`}>
          <span className="premium-crown" aria-hidden="true">
            <CrownIcon width={24} height={24} />
          </span>
          <div className="premium-text">
            <p className="premium-title">
              {unlocked ? 'وضع البرمجة مفتوح' : 'الترقية إلى النسخة المميزة'}
            </p>
            <p className="premium-sub">
              {unlocked
                ? 'مفتوح على الجهاز ده بكود التفعيل. تقدر تدخل وتكتب كود دلوقتي.'
                : 'وضع البرمجة بريميوم — بيتفتح بكود التفعيل بس.'}
            </p>
          </div>
          <div className="premium-actions">
            <button className="premium-btn" onClick={onPremium}>
              {unlocked ? 'ادخل الوضع' : 'افتح بالكود'}
            </button>
            {unlocked && codingActive ? (
              <button className="premium-lock" onClick={onLock} aria-label="اقفل وضع البرمجة">
                <LockIcon width={13} height={13} />
              </button>
            ) : null}
          </div>
        </section>

        <section className="recent">
          <div className="recent-head">
            <button className="recent-all" onClick={onSeeAll}>
              عرض الكل
              <ArrowIcon width={14} height={14} />
            </button>
            <h2 className="recent-title">
              <ChatIcon width={16} height={16} />
              آخر المحادثات
            </h2>
          </div>
          {recent.length ? (
            <div className="recent-list">
              {recent.map((conv) => (
                <button key={conv.id} className="recent-item" onClick={() => onOpenConvo(conv.id)}>
                  <span className="recent-go" aria-hidden="true">
                    <ArrowIcon width={15} height={15} />
                  </span>
                  <span className="recent-text">
                    <span className="recent-name">{conv.title}</span>
                    <span className="recent-time">{ago(conv.updatedAt)}</span>
                  </span>
                  <span className="recent-icon" aria-hidden="true">
                    <ChatIcon width={17} height={17} />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="recent-empty">لسه مفيش محادثات. اكتب سؤالك فوق وأنا أبدأ معاك.</p>
          )}
        </section>

        <p className="home-foot">RekoAi ممكن يغلط. راجع الإجابة المهمة مع كتابك.</p>
      </div>
    </div>
  );
}
