"use client";

import type { StudyPlan } from "../lib/types";
import { CalendarIcon } from "./Icons";

export default function PlanCard({ plan }: { plan: StudyPlan }) {
  const totalMinutes = plan.days.reduce((acc, day) => acc + day.minutes, 0);
  const hours = Math.round((totalMinutes / 60) * 10) / 10;
  return (
    <div className="card">
      <div className="card-head">
        <CalendarIcon size={18} />
        {plan.title}
        <span className="tag">{plan.days.length} يوم</span>
      </div>
      <div className="plan-list">
        {plan.days.map((day, i) => (
          <div className="plan-day" key={i}>
            <div className="plan-day-head">
              <span className="plan-badge">{day.day}</span>
              <b>{day.title}</b>
              <span className="mins">{day.minutes} دقيقة</span>
            </div>
            <ul>
              {day.tasks.map((task, j) => (
                <li key={j}>{task}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {plan.tips.length > 0 ? (
        <div className="tips">
          <b>نصايح</b>
          <ul>
            {plan.tips.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="quiz-foot">
        <span className="mini">إجمالي وقت المذاكرة: {hours} ساعة</span>
      </div>
    </div>
  );
}
