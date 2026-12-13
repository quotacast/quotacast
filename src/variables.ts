// Biến số biết TRƯỚC khi chạy (docs/bien-so.md, nhóm A), quy thành mã bậc để dùng làm tín hiệu dự báo.
import type { CommandRecord } from './records.ts';

export const VARIABLES = ['c0', 'model', 'effort', 'tools', 'images', 'lang', 'intent', 'interaction', 'idle', 'quota', 'prev'] as const;
export type Variable = (typeof VARIABLES)[number];
/** C0 nằm sẵn trong công thức, ý định là cách chia nhóm; còn lại lọc nhóm theo mã bậc. */
export type Signal = Exclude<Variable, 'c0' | 'intent'>;
export type Query = Partial<Record<Signal, string>>;

/**
 * Tín hiệu đã "chứng minh" trên lệnh mới (docs/bien-so.md) mới được đưa vào dự báo.
 * Chạy lại phép thử: node src/cli.ts bien-so
 */
export const PROVEN: Signal[] = ['lang'];

export interface Known {
  model?: string;
  effort?: string;
  toolTokens?: number;
  images?: number;
  lang?: string;
  interaction?: string;
  /** null: lệnh đầu phiên. */
  idleMs?: number | null;
  /** % hạn mức 5 giờ đã dùng. */
  quota?: number;
  /** Số bước giữa của vài lệnh trước trong phiên; null: lệnh đầu phiên. */
  prevN?: number | null;
}

const step = (v: number, cuts: number[], names: string[]) => names[cuts.filter((c) => v >= c).length]!;
const MINUTE = 60_000;

export function bucketsOf(k: Known): Query {
  const out: Query = {};
  if (k.model) out.model = k.model;
  if (k.effort) out.effort = k.effort;
  if (k.toolTokens !== undefined) out.tools = step(k.toolTokens, [15_000, 30_000], ['it', 'vua', 'nhieu']);
  if (k.images !== undefined) out.images = step(k.images, [1, 6], ['0', '1-5', '6+']);
  if (k.lang) out.lang = k.lang;
  if (k.interaction) out.interaction = k.interaction;
  if (k.idleMs !== undefined) out.idle = k.idleMs === null ? 'dau-phien' : step(k.idleMs, [5 * MINUTE, 60 * MINUTE], ['lien', 'nghi-ngan', 'nghi-dai']);
  if (k.quota !== undefined) out.quota = step(k.quota, [50, 80], ['thap', 'giua', 'cao']);
  if (k.prevN !== undefined) out.prev = k.prevN === null ? 'dau-phien' : step(k.prevN, [4, 11], ['ngan', 'vua', 'dai']);
  return out;
}

export const bucketsOfRecord = (r: CommandRecord & { quota?: { before?: number } }): Query => bucketsOf({
  model: r.steps[0]?.model ?? r.model, effort: r.effort, toolTokens: r.env?.toolTokens, images: r.images, lang: r.lang,
  interaction: r.interaction, idleMs: r.idleMs, quota: r.quota?.before, prevN: r.prevN,
});

/** Số bước giữa của tối đa 3 lệnh gần nhất. */
export function recentSteps(earlier: { n: number }[]): number | null {
  const last = earlier.slice(-3).map((r) => r.n).sort((a, b) => a - b);
  return last.length ? last[(last.length - 1) >> 1]! : null;
}

/** Những gì biết được ngay lúc người dùng gửi lệnh mới trong một phiên. */
export function queryNow(session: CommandRecord[], now: string, extra: Pick<Known, 'lang' | 'quota'> = {}): Query {
  const last = session[session.length - 1];
  return bucketsOf({
    ...(last && { model: last.model, effort: last.effort, toolTokens: last.env?.toolTokens, images: last.imagesEnd, lang: last.lang }),
    ...extra,
    idleMs: last ? Date.parse(now) - Date.parse(last.lastStep) : null,
    prevN: recentSteps(session),
  });
}
