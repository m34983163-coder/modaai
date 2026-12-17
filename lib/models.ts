/**
 * The two study models the student chooses between, by name.
 *
 * The daily numbers come from Google's free tier, which is applied per PROJECT
 * (one API key = one project), so they are the whole app's budget for a day:
 *   - the Lite model: about 500 requests a day on the free tier;
 *   - the strong model: about 20 requests a day on the free tier.
 * Only Mohammed can confirm his real numbers in AI Studio, so they live here as
 * two constants and nothing else needs touching when they change.
 *
 * A person's own share is that total divided by the number of registered people
 * that day, with a floor so a crowded project still gives everyone a couple of
 * answers, and a cap so one person cannot burn the whole day on their own.
 */
export type StudyModelId = 'rekoen' | 'vip';

export type StudyModel = {
  id: StudyModelId;
  /** The name shown in the app. */
  label: string;
  /** One short Arabic line under the name. */
  hint: string;
  /** Answers the whole project may use per day on the free tier. */
  dailyAnswers: number;
  /** Most answers one person can get from this model in a day. */
  maxPerPerson: number;
  /** Never fewer than this many answers a person. */
  minPerPerson: number;
  /** Which class of Gemini model this choice asks for. */
  prefer: 'lite' | 'best';
};

export const STUDY_MODELS: StudyModel[] = [
  {
    id: 'rekoen',
    label: 'Rekoen',
    hint: 'سريع وخفيف، مناسب للأسئلة اليومية والشرح السريع.',
    dailyAnswers: 500,
    maxPerPerson: 60,
    minPerPerson: 2,
    prefer: 'lite',
  },
  {
    id: 'vip',
    label: 'Reko.vip',
    hint: 'أقوى في المسائل الصعبة والشرح الطويل خطوة بخطوة.',
    dailyAnswers: 20,
    maxPerPerson: 10,
    minPerPerson: 2,
    prefer: 'best',
  },
];

/**
 * The free fallback provider (OpenRouter's free Nemotron): one shared daily
 * allowance for both names, because it is a single quota on a single key.
 */
export const FALLBACK_DAILY_ANSWERS = 50;
/** The small chip shown on an answer that came from the fallback. */
export const FALLBACK_LABEL = 'احتياطي';

/**
 * A token estimate per answer, used only as a backstop: if the answers counter
 * and the real token usage ever drift apart, the project still stops near the
 * budget instead of running past it.
 */
export const TOKENS_PER_ANSWER_ESTIMATE = 6_000;

export function studyModel(id: unknown): StudyModel {
  return STUDY_MODELS.find((model) => model.id === id) || STUDY_MODELS[0];
}

export function isStudyModel(id: unknown): id is StudyModelId {
  return id === 'rekoen' || id === 'vip';
}

/** Today's share for one person, from the project total and the people count. */
export function shareFor(model: StudyModel, people: number): number {
  const count = Math.max(1, Math.floor(people || 1));
  const share = Math.floor(model.dailyAnswers / count);
  return Math.max(model.minPerPerson, Math.min(model.maxPerPerson, share));
}
