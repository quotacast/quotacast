// Hạn mức lấy từ dữ liệu Claude Code đưa cho thanh trạng thái (trường rate_limits).
// Nguồn: https://code.claude.com/docs/en/statusline (đọc ngày 2026-12-03). Không dùng thông tin đăng nhập.
// Quy tắc riêng tư: dữ liệu đầu vào có đường dẫn và tên phiên; chỉ giữ mốc thời gian và con số hạn mức.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { isBenchEnv } from './bench.ts';

export interface Window {
  /** Phần trăm hạn mức đã dùng. */
  used: number;
  /** Giờ đặt lại, giây Unix. */
  resetsAt: number;
}

export interface Sample {
  time: string;
  fiveHour?: Window;
  sevenDay?: Window;
  /** Mốc ghi trong phiên bài test (bench): mặc định không dùng cho lịch sử thật. */
  bench?: boolean;
}

const KEYS = ['fiveHour', 'sevenDay'] as const;

export function defaultStoreDir(): string {
  return process.env.TOKEN_FORECAST_DIR || path.join(homedir(), '.token-forecast');
}

const storeFile = (dir: string) => path.join(dir, 'han-muc.jsonl');

function readWindow(used: unknown, resetsAt: unknown): Window | undefined {
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0) return undefined;
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || resetsAt <= 0) return undefined;
  return { used, resetsAt };
}

/** Trích số hạn mức từ JSON của thanh trạng thái. Không có số nào thì trả về null. */
export function parseStatus(text: string, now: Date, options: { bench?: boolean } = {}): Sample | null {
  let data: any;
  // Không in lỗi của JSON.parse: thông báo lỗi có thể chứa nội dung đầu vào.
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch { return null; }
  const limits = data?.rate_limits;
  const fiveHour = readWindow(limits?.five_hour?.used_percentage, limits?.five_hour?.resets_at);
  const sevenDay = readWindow(limits?.seven_day?.used_percentage, limits?.seven_day?.resets_at);
  if (!fiveHour && !sevenDay) return null;
  const bench = options.bench === true || isBenchEnv();
  return { time: now.toISOString(), ...(fiveHour && { fiveHour }), ...(sevenDay && { sevenDay }), ...(bench && { bench: true }) };
}

export async function readSamples(dir: string, options: { includeBench?: boolean } = {}): Promise<Sample[]> {
  let text: string;
  try {
    text = await readFile(storeFile(dir), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const samples: Sample[] = [];
  for (const line of text.split('\n')) {
    try {
      const s = JSON.parse(line);
      if (typeof s?.time === 'string' && (options.includeBench || !s.bench)) samples.push(s);
    } catch { /* dòng trống hoặc ghi dở: bỏ qua */ }
  }
  return samples;
}

/**
 * Số của cửa sổ hạn mức đang chạy. Trong một cửa sổ, % chỉ tăng, nên lấy số lớn nhất:
 * phiên đang để yên có thể gửi lại số cũ.
 */
export function current(samples: Sample[], key: (typeof KEYS)[number], now: Date): Window | undefined {
  let best: Window | undefined;
  for (const s of samples) {
    if (s.bench) continue;
    const w = s[key];
    if (!w || w.resetsAt * 1000 <= now.getTime()) continue;
    if (!best || w.resetsAt > best.resetsAt || (w.resetsAt === best.resetsAt && w.used > best.used)) best = w;
  }
  return best;
}

/**
 * Người dùng gói (hiện %) hay người dùng API (hiện USD): gói là khi Claude Code đã đưa số hạn mức
 * trong 7 ngày gần đây. Thanh trạng thái và hook cùng dùng đúng hàm này.
 */
export function isPlanUser(samples: Sample[], now: Date): boolean {
  const recent = now.getTime() - 7 * 24 * 3600 * 1000;
  return samples.some((s) => (s.fiveHour || s.sevenDay) && Date.parse(s.time) > recent);
}

/** Chỉ ghi khi có tin mới (cửa sổ mới hoặc % tăng). Trả về true nếu đã ghi. */
export async function saveSample(dir: string, sample: Sample): Promise<boolean> {
  if (sample.bench) {
    await mkdir(dir, { recursive: true });
    await appendFile(storeFile(dir), `${JSON.stringify(sample)}\n`, 'utf8');
    return true;
  }
  const old = await readSamples(dir);
  const now = new Date(sample.time);
  const isNews = KEYS.some((key) => {
    const w = sample[key];
    if (!w) return false;
    const best = current(old, key, now);
    return !best || w.resetsAt > best.resetsAt || (w.resetsAt === best.resetsAt && w.used > best.used);
  });
  if (!isNews) return false;
  await mkdir(dir, { recursive: true });
  await appendFile(storeFile(dir), `${JSON.stringify(sample)}\n`, 'utf8');
  return true;
}

const percent = (w: Window) => `${String(Math.round(w.used * 10) / 10).replace('.', ',')}%`;
const clock = (w: Window) => new Date(w.resetsAt * 1000).toLocaleString('sv-SE').slice(0, 16);

/** Một dòng ngắn cho thanh trạng thái. */
export function statusText(samples: Sample[], now: Date): string {
  const five = current(samples, 'fiveHour', now);
  const week = current(samples, 'sevenDay', now);
  const parts: string[] = [];
  if (five) parts.push(`5 giờ: đã dùng ${percent(five)} (đặt lại ${clock(five).slice(11)})`);
  if (week) parts.push(`tuần: ${percent(week)}`);
  return parts.length ? `Hạn mức ${parts.join(' · ')}` : 'Hạn mức: chưa có số';
}

export function limitReport(samples: Sample[], now: Date, lang: 'vi' | 'en' = 'vi'): string {
  const vi = lang === 'vi';
  if (!samples.length) {
    return vi ? 'Chưa ghi được số hạn mức nào. Cần cài lệnh "log-quota" làm thanh trạng thái của Claude Code.'
      : 'No limit numbers recorded yet. Install "log-quota" as the Claude Code status line command.';
  }
  const show = (v: number) => (vi ? percent({ used: v, resetsAt: 0 }) : `${Math.round(v * 10) / 10}%`);
  const line = (label: string, w: Window | undefined) => {
    if (!w) return `${label}: ${vi ? 'chưa có số cho cửa sổ hiện tại' : 'no number for the current window'}`;
    const left = Math.max(0, 100 - w.used);
    return vi ? `${label}: đã dùng ${show(w.used)}, còn ${show(left)}, đặt lại ${clock(w)}`
      : `${label}: ${show(w.used)} used, ${show(left)} left, resets ${clock(w)}`;
  };
  const last = new Date(samples[samples.length - 1]!.time).toLocaleString('sv-SE').slice(0, 16);
  return [
    line(vi ? 'Hạn mức 5 giờ' : '5-hour limit', current(samples, 'fiveHour', now)),
    line(vi ? 'Hạn mức tuần ' : 'Weekly limit', current(samples, 'sevenDay', now)),
    '',
    vi ? `Số mới nhất ghi lúc ${last}. Đã ghi ${samples.length} lần thay đổi.` : `Latest number recorded at ${last}. ${samples.length} changes recorded.`,
    vi ? 'Nguồn: số Claude Code đưa cho thanh trạng thái. Phần dùng sau lần ghi cuối chưa được tính.'
      : 'Source: numbers Claude Code gives the status line. Usage after the last record is not counted.',
  ].join('\n');
}
