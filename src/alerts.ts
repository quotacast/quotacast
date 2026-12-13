// Khi nào thì lên tiếng. Ngưỡng nằm trong file cấu hình; nhích vài % thì im lặng.
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Config } from './config.ts';
import type { Forecast } from './forecast.ts';
import type { Window } from './limits.ts';
import { emptyMix, mixOf, toPercent, type Conversion, type Mix } from './percent.ts';
import { readJson, writeJson } from './store.ts';
import type { TimelineTurn } from './types.ts';

/** Phần đã tiêu từ một mốc: mọi lượt của phiên (kể cả agent con) sau mốc đó. */
export function spentSince(turns: TimelineTurn[], session: string, time: string) {
  const mix = emptyMix();
  let usd = 0;
  for (const t of turns) {
    if (t.sessionId !== session || t.time < time) continue;
    usd += t.usd;
    const m = mixOf(t.model, t.usage);
    for (const k of Object.keys(mix) as (keyof Mix)[]) mix[k] += m[k];
  }
  return { usd, mix };
}

export function isBloated(config: Config, conversion: Conversion, f: Forecast | null, spent: { usd: number; mix: Mix }): boolean {
  if (!f?.hi || spent.usd <= f.hi.usd) return false;
  const now = toPercent(conversion, spent.usd, spent.mix), upper = toPercent(conversion, f.hi.usd, f.hi.mix);
  return now !== null && upper !== null ? now - upper >= config.phinh_diem : spent.usd >= f.hi.usd * (1 + config.phinh_ty_le);
}

/** Lệnh lớn: cận trên vượt phần cho phép của hạn mức còn lại, hoặc vượt luôn phần còn lại. */
export function bigCommand(config: Config, upper: number | undefined, used: number | undefined): { left: number; over: boolean } | null {
  if (upper === undefined || used === undefined) return null;
  const left = Math.max(0, 100 - used);
  const over = upper > left;
  return over || upper > config.nguong_lenh_lon * left ? { left, over } : null;
}

/** Mã băm của lệnh (bỏ thẻ bao đoạn dán, vì mã trên thẻ có thể đổi khi gửi lại). Không lưu nội dung. */
export const promptHash = (session: string, prompt: string) =>
  createHash('sha256').update(`${session}\n${prompt.replace(/<\/?pasted_content[^>]*>/g, '').trim()}`).digest('hex');

/** Pin yếu: trả về phần còn lại nếu vừa xuống tới một mức chưa báo trong cửa sổ này (và ghi nhớ đã báo). */
export async function batteryDue(store: string, config: Config, window: Window | undefined): Promise<number | null> {
  if (!window) return null;
  const left = Math.max(0, 100 - window.used);
  const reached = config.muc_pin.filter((level) => left <= level);
  if (!reached.length) return null;
  const file = path.join(store, 'pin.json');
  const saved = await readJson<{ resetsAt?: number; told?: number[] }>(file, {});
  const told = saved.resetsAt === window.resetsAt ? saved.told ?? [] : [];
  if (reached.every((level) => told.includes(level))) return null;
  // Tụt qua nhiều mức cùng lúc thì chỉ báo một lần.
  await writeJson(file, { resetsAt: window.resetsAt, told: [...new Set([...told, ...reached])] });
  return left;
}
