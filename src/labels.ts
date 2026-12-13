// Nhãn [tf] do agent ghi trong câu trả lời. Giữ mã ngắn, thêm vài chữ mô tả nếu agent ghi.
/** Tầng 1: ý định của người dùng. */
export const TYPES = ['question', 'explore', 'change', 'fix', 'build', 'ops', 'run-plan'] as const;
export type WorkType = (typeof TYPES)[number];

/** Mã cũ trong lịch sử. data-analysis tùy việc có viết script hay không. */
const OLD_TYPES: Record<string, WorkType> = { 'small-edit': 'change', feature: 'build', bugfix: 'fix' };
export type RawType = WorkType | 'small-edit' | 'feature' | 'bugfix' | 'data-analysis';
const RAW: readonly string[] = [...TYPES, ...Object.keys(OLD_TYPES), 'data-analysis'];

/** Quy đổi mã cũ khi đọc (không sửa lịch sử). */
export function intentOf(code: string | undefined, wroteScript = false): WorkType | undefined {
  if (!code) return undefined;
  if (code === 'data-analysis') return wroteScript ? 'build' : 'explore';
  if (Object.hasOwn(OLD_TYPES, code)) return OLD_TYPES[code];
  return (TYPES as readonly string[]).includes(code) ? (code as WorkType) : undefined;
}

/** Tầng 2: khu vực cố định; `new` là không thuộc khu vực nào. */
export const TOPICS = ['measure', 'forecast', 'hooks', 'display', 'docs', 'bench', 'new'] as const;
export type Topic = (typeof TOPICS)[number];
const OLD_TOPICS: Record<string, Topic> = { 'du-bao-hien-thi': 'display', 'giao-dien': 'display', 'du-bao-lenh': 'forecast', 'doc-log': 'measure' };

/** Quy đổi tên cũ khi đọc. Mã lạ coi là `new`. */
export function topicOf(code: string): Topic {
  if (Object.hasOwn(OLD_TOPICS, code)) return OLD_TOPICS[code]!;
  return (TOPICS as readonly string[]).includes(code) ? (code as Topic) : 'new';
}

/** Kiểu tương tác theo cách phân loại của Anthropic. */
export const INTERACTIONS = ['directive', 'feedback-loop', 'task-iteration', 'learning', 'validation'] as const;
export type Interaction = (typeof INTERACTIONS)[number];

export interface Label {
  kind: 'tam' | 'phinh' | 'chot';
  time: string;
  type?: RawType;
  topic?: string;
  interaction?: Interaction;
  /** Vài chữ mô tả. Chỉ lưu trên máy. */
  note?: string;
  /** Lý do phình, dạng mã ngắn. */
  reason?: string;
  /** Loại việc tiếp theo mà agent đề xuất. */
  next?: RawType;
}

/** Chuẩn hóa mã cũ trong nhãn đã đọc. */
export const normalizeLabels = (labels: Label[], wroteScript = false): Label[] => labels.map((l) => ({
  ...l,
  ...(l.type && { type: intentOf(l.type, wroteScript)! }),
  ...(l.next && { next: intentOf(l.next)! }),
  ...(l.topic && { topic: topicOf(l.topic) }),
}));

const LINE = /^[ \t]*\[tf\][ \t]+(tam|phinh|chot):[ \t]*(.*)$/gm;
const FIELD = /(type|topic|kieu|ly_do|bao_gia_tiep)=([^\s,;]*)/g;
// Mô tả đứng cuối dòng, lấy tới hết dòng.
const NOTE = /(?:^|\s)mo_ta=(.*)$/;
const NOTE_MAX = 80;
const CONTROL = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))|[\x00-\x1f\x7f-\x9f]/g;
const SECRET = /\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}/g;
/** Che chuỗi kiểu khóa bí mật và bỏ ký tự điều khiển trước khi lưu mô tả. */
const clipNote = (v: string) => v.replace(CONTROL, '').replace(SECRET, '***').trim().slice(0, NOTE_MAX);
// Mã chỉ gồm chữ, số, gạch nối; chỗ trống mẫu kiểu <loại> không được nhận.
const CODE = /^[\p{L}\p{N}_-]{1,40}$/u;

export function parseLabels(text: string, time: string): Label[] {
  const found: Label[] = [];
  for (const match of text.matchAll(LINE)) {
    const label: Label = { kind: match[1] as Label['kind'], time };
    const note = NOTE.exec(match[2]!);
    const fields = note ? match[2]!.slice(0, note.index) : match[2]!;
    for (const [, key, value] of fields.matchAll(FIELD)) {
      if (!value || !CODE.test(value)) continue;
      if (key === 'type' && RAW.includes(value)) label.type = value as RawType;
      else if (key === 'topic') label.topic = value;
      else if (key === 'kieu' && (INTERACTIONS as readonly string[]).includes(value)) label.interaction = value as Interaction;
      else if (key === 'ly_do') label.reason = value;
      else if (key === 'bao_gia_tiep' && RAW.includes(value)) label.next = value as RawType;
    }
    const words = note?.[1] ? clipNote(note[1]) : '';
    if (words && !words.startsWith('<')) label.note = words;
    // Dòng chốt chỉ cần khi báo giá việc tiếp theo, nên không bắt buộc có type.
    const usable = label.kind === 'phinh' ? label.reason : label.kind === 'chot' ? label.type || label.next : label.type;
    if (usable) found.push(label);
  }
  return found;
}

const last = (labels: Label[], kind: Label['kind']) => labels.filter((l) => l.kind === kind).pop();
export const finalLabel = (labels: Label[]) => last(labels, 'chot');
export const draftLabel = (labels: Label[]) => labels.find((l) => l.kind === 'tam');
export const bloatLabel = (labels: Label[]) => last(labels, 'phinh');
/** Việc tiếp theo mà dòng chốt đề xuất. */
export const nextOf = (labels: Label[]): WorkType | undefined => intentOf(finalLabel(labels)?.next);
