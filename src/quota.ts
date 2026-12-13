// Thử quy đổi chi phí sang % hạn mức 5 giờ, và kiểm tra cảnh báo kịp. Chỉ làm việc với con số.
import type { Sample } from './limits.ts';

export const MIN_SAMPLES = 5;
const WINDOW_MS = 5 * 60 * 60 * 1000;

export interface Point { time: string; window: number; used: number; usd: number; predicted: number | null }

export interface Conversion { samples: number; windows: number; points: Point[] }

/**
 * Với mỗi điểm: cộng chi phí từ đầu cửa sổ tới lúc ghi. Hệ số %/USD để dự đoán điểm đó
 * chỉ học từ CÁC CỬA SỔ KHÁC (mỗi cửa sổ lấy điểm ghi cuối).
 */
export function convert(samples: Sample[], timeline: { time: string; usd: number }[]): Conversion {
  const raw = samples.flatMap((s) => {
    const w = s.fiveHour;
    if (!w) return [];
    const from = w.resetsAt * 1000 - WINDOW_MS, to = Date.parse(s.time);
    const usd = timeline.reduce((sum, t) => {
      const at = Date.parse(t.time);
      return at >= from && at <= to ? sum + t.usd : sum;
    }, 0);
    return [{ time: s.time, window: w.resetsAt, used: w.used, usd, predicted: null as number | null }];
  }).sort((a, b) => a.time.localeCompare(b.time));
  const lastOf = new Map(raw.map((p) => [p.window, p]));
  const points = raw.map((p) => {
    const others = [...lastOf.values()].filter((o) => o.window !== p.window && o.usd > 0);
    const usd = others.reduce((a, o) => a + o.usd, 0);
    return usd > 0 ? { ...p, predicted: (others.reduce((a, o) => a + o.used, 0) / usd) * p.usd } : p;
  });
  return { samples: raw.length, windows: lastOf.size, points };
}

/** Số lần hạn mức thật sự hết trong dữ liệu đã ghi (đếm theo cửa sổ). */
export function exhaustedWindows(samples: Sample[]): number {
  return new Set(samples.flatMap((s) => (s.fiveHour && s.fiveHour.used >= 100 ? [s.fiveHour.resetsAt] : []))).size;
}
