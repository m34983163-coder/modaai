export type Role = 'user' | 'assistant';

export type Msg = {
  id: string;
  role: Role;
  content: string;
  at: number;
  error?: boolean;
  /** Downscaled JPEG data URLs attached to this message. */
  images?: string[];
};

export type Doc = {
  name: string;
  text: string;
  chars: number;
};

export type Conversation = {
  id: string;
  title: string;
  levelId: string;
  trackId: string | null;
  doc: Doc | null;
  messages: Msg[];
  createdAt: number;
  updatedAt: number;
};

export type Prefs = {
  levelId: string;
  trackId: string | null;
  mode?: 'study' | 'coding';
};
