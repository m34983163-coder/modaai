export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  quiz?: Quiz | null;
  plan?: StudyPlan | null;
  pending?: boolean;
  error?: boolean;
};

export type QuizQuestion = {
  question: string;
  options: string[];
  answer: number;
  why: string;
};

export type Quiz = {
  title: string;
  questions: QuizQuestion[];
};

export type PlanDay = {
  day: string;
  title: string;
  tasks: string[];
  minutes: number;
};

export type StudyPlan = {
  title: string;
  days: PlanDay[];
  tips: string[];
};

export type DocPayload =
  | { kind: "text"; name: string; text: string }
  | { kind: "image"; name: string; images: string[]; mime: string };

export type AiTask = "chat" | "quiz" | "plan" | "summary";

export type AiRequest = {
  task: AiTask;
  doc: DocPayload;
  messages: { role: ChatRole; text: string }[];
  days?: number;
};

export type AiResponse = {
  ok: boolean;
  text?: string;
  quiz?: Quiz;
  plan?: StudyPlan;
  error?: string;
  provider?: string;
};
