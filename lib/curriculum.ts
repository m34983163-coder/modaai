export type LevelId = 'g1' | 'g2' | 'g3' | 'b2' | 'b3';

export type Level = {
  id: LevelId;
  name: string;
  short: string;
  needsTrack: boolean;
  blurb: string;
};

export type Track = {
  id: string;
  name: string;
  b2: string;
  b3: string;
};

export const LEVELS: Level[] = [
  { id: 'g1', name: 'أولى ثانوي', short: 'أولى ثانوي', needsTrack: false, blurb: 'الثانوية العامة المصرية' },
  { id: 'g2', name: 'تانية ثانوي', short: 'تانية ثانوي', needsTrack: false, blurb: 'الثانوية العامة المصرية' },
  { id: 'g3', name: 'تالتة ثانوي (عام)', short: 'تالتة ثانوي', needsTrack: false, blurb: 'علمي علوم / علمي رياضة / أدبي' },
  { id: 'b2', name: 'البكالوريا - الصف الثاني', short: 'بكالوريا ٢', needsTrack: true, blurb: 'نظام البكالوريا المصرية' },
  { id: 'b3', name: 'البكالوريا - الصف الثالث', short: 'بكالوريا ٣', needsTrack: true, blurb: 'نظام البكالوريا المصرية' },
];

export const TRACKS: Track[] = [
  { id: 'med', name: 'مسار الطب وعلوم الحياة', b2: 'الفيزياء أو الرياضيات', b3: 'الأحياء + الكيمياء (مستوى متقدم)' },
  { id: 'eng', name: 'مسار الهندسة وعلوم الحاسب', b2: 'الكيمياء أو البرمجة والذكاء الاصطناعي', b3: 'الرياضيات + الفيزياء (مستوى متقدم)' },
  { id: 'biz', name: 'مسار الأعمال', b2: 'المحاسبة أو إدارة الأعمال', b3: 'الاقتصاد (مستوى متقدم) + الرياضيات' },
  { id: 'art', name: 'مسار الآداب والفنون', b2: 'علم النفس أو اللغة الأجنبية الثانية', b3: 'الجغرافيا (مستوى متقدم) + الإحصاء' },
];

export function getLevel(id?: string | null): Level {
  return LEVELS.find((l) => l.id === id) || LEVELS[2];
}

export function getTrack(id?: string | null): Track | null {
  return TRACKS.find((t) => t.id === id) || null;
}
