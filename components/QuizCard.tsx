"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Quiz } from "../lib/types";
import { CheckIcon, QuizIcon, RefreshIcon, WarnIcon } from "./Icons";

type Props = {
  quiz: Quiz;
  onRetry: () => void;
  onExplain: (question: string) => void;
  busy?: boolean;
};

const LETTERS = ["أ", "ب", "ج", "د", "هـ"];

export default function QuizCard({ quiz, onRetry, onExplain, busy }: Props) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [done, setDone] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);

  const question = quiz.questions[index];
  const chosen = answers[index];
  const revealed = chosen !== undefined;
  const total = quiz.questions.length;

  useEffect(() => {
    const target = revealed ? footRef.current : cardRef.current;
    target?.scrollIntoView({ block: revealed ? "nearest" : "start", behavior: "smooth" });
  }, [index, revealed, done]);

  const correctCount = useMemo(
    () => quiz.questions.reduce((acc, q, i) => (answers[i] === q.answer ? acc + 1 : acc), 0),
    [answers, quiz.questions],
  );

  if (done) {
    const pct = Math.round((correctCount / total) * 100);
    const message =
      pct >= 80 ? "ممتاز! انت فاهم المستند كويس." : pct >= 50 ? "كويس، محتاج مراجعة بسيطة." : "محتاج ترجع للمستند تاني، بس عادي.";
    return (
      <div className="card" ref={cardRef}>
        <div className="card-head">
          <QuizIcon size={18} />
          نتيجة الامتحان
          <span className="tag">{total} أسئلة</span>
        </div>
        <div className="score">
          <div className="score-ring" style={{ ["--pct" as string]: pct }}>
            <span>{pct}%</span>
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>
              {correctCount} من {total}
            </div>
            <div style={{ fontSize: 13.4, color: "var(--muted)" }}>{message}</div>
          </div>
        </div>
        <div className="quiz-foot">
          <button className="btn btn-primary" style={{ padding: "9px 16px", fontSize: 13.6 }} onClick={onRetry} disabled={busy}>
            <RefreshIcon size={16} />
            امتحنّي تاني
          </button>
          <button
            className="btn btn-ghost"
            style={{ padding: "9px 14px", fontSize: 13.6 }}
            onClick={() => onExplain("اشرحلي النقط اللي بتتكلم عنها الأسئلة اللي جات في الامتحان.")}
            disabled={busy}
          >
            اشرحلي تاني
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card" ref={cardRef}>
      <div className="card-head">
        <QuizIcon size={18} />
        {quiz.title}
        <span className="tag">
          {index + 1} من {total}
        </span>
      </div>
      <p className="q-text">{question.question}</p>
      <div className="opts">
        {question.options.map((option, i) => {
          const isCorrect = revealed && i === question.answer;
          const isWrong = revealed && i === chosen && i !== question.answer;
          return (
            <button
              key={i}
              className={`opt${isCorrect ? " correct" : ""}${isWrong ? " wrong" : ""}`}
              disabled={revealed}
              onClick={() => setAnswers((prev) => ({ ...prev, [index]: i }))}
            >
              <span className="key">{LETTERS[i] || i + 1}</span>
              <span>{option}</span>
              {isCorrect ? <CheckIcon size={16} /> : null}
              {isWrong ? <WarnIcon size={16} /> : null}
            </button>
          );
        })}
      </div>

      {revealed ? (
        <>
          <div className="why">
            <b>{chosen === question.answer ? "صح. " : "الإجابة الصح: " + LETTERS[question.answer] + ". "}</b>
            {question.why}
          </div>
          <div className="quiz-foot" ref={footRef}>
            <div className="progress">
              <i style={{ width: `${((index + (revealed ? 1 : 0)) / total) * 100}%` }} />
            </div>
            <button
              className="btn btn-primary"
              style={{ padding: "9px 16px", fontSize: 13.6 }}
              onClick={() => {
                if (index + 1 >= total) setDone(true);
                else setIndex(index + 1);
              }}
            >
              {index + 1 >= total ? "شوف النتيجة" : "السؤال التالي"}
            </button>
          </div>
        </>
      ) : (
        <div className="quiz-foot">
          <div className="progress">
            <i style={{ width: `${(index / total) * 100}%` }} />
          </div>
          <span className="mini">اختار إجابة</span>
        </div>
      )}
    </div>
  );
}
