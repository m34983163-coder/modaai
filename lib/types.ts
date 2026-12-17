export type Role = 'user' | 'assistant';

export type Msg = {
  id: string;
  role: Role;
  content: string;
  at: number;
  error?: boolean;
  /** The answer stopped at the time limit and can be continued. */
  partial?: boolean;
  /** This answer came from the free fallback provider. */
  fallback?: boolean;
  /** Downscaled JPEG data URLs attached to this message. */
  images?: string[];
};

export type Doc = {
  name: string;
  text: string;
  chars: number;
};

/** An answer still being written on the server. */
export type PendingJob = { jobId: string; msgId: string; at: number };

export type Conversation = {
  id: string;
  title: string;
  levelId: string;
  trackId: string | null;
  doc: Doc | null;
  messages: Msg[];
  createdAt: number;
  updatedAt: number;
  pending?: PendingJob | null;
};

export type Prefs = {
  levelId: string;
  trackId: string | null;
  mode?: 'study' | 'coding';
  /** Which study model the student picked: Rekoen or Reko.vip. */
  model?: 'rekoen' | 'vip';
};
