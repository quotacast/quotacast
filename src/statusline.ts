// Dòng trên thanh trạng thái, ba trạng thái: đang chờ người dùng gõ (dự báo lệnh tới), cảnh báo (⚠, đổi màu),
// đang chạy (khoảng dự báo của lệnh đang chạy). Thật ngắn.
import { bigCommand, isBloated, spentSince } from './alerts.ts';
import { readConfig, type Config } from './config.ts';
import { forecast, running, type Forecast } from './forecast.ts';
import { defaultProjectsDir, readHistory, safeTranscript } from './history.ts';
import { forecastFor, outlookFor, readState, viewOf, type Mark } from './hooks.ts';
import { draftLabel, intentOf, nextOf } from './labels.ts';
import { current, parseStatus, readSamples, saveSample, type Sample, type Window } from './limits.ts';
import { afterText, approx, percentRange, percentText, rangeText, thousands, toneOf, usdText, type View } from './messages.ts';
import { digests, type Digest } from './records.ts';
import { combine, learnable, readDigests, type Dataset } from './store.ts';
import { bucketsOfRecord } from './variables.ts';

const STALE_MS = 6 * 60 * 60 * 1000;
export type Level = 'normal' | 'warn' | 'alert';
/** Mã màu ANSI: bình thường thì nhạt. */
const COLOR: Record<Level, string> = { normal: '2', warn: '33', alert: '31' };

const clock = (w: Window) => new Date(w.resetsAt * 1000).toLocaleString('sv-SE').slice(11, 16);

export function limitPart(config: Config, samples: Sample[], now: Date): string {
  const vi = config.ngon_ngu === 'vi';
  const five = current(samples, 'fiveHour', now), week = current(samples, 'sevenDay', now);
  const parts: string[] = [];
  if (five) {
    const low = toneOf(config.muc_pin, 100 - five.used) !== 'calm';
    parts.push(`${low ? '⚠ ' : ''}5h ${percentText(config.ngon_ngu, five.used).replace(/[.,]0%$/, '%')} (${vi ? 'đặt lại' : 'resets'} ${clock(five)})`);
  }
  if (week) parts.push(`${vi ? 'tuần' : 'week'} ${Math.round(week.used)}%`);
  return parts.length ? parts.join(' · ') : vi ? 'hạn mức: chưa có số' : 'limit: no data yet';
}

function marksOf(view: View, f: Forecast): string {
  const vi = view.lang === 'vi';
  const marks = [
    f.step && `${vi ? 'bước' : 'step'} ${f.step}`,
    f.status !== 'ok' && (vi ? 'ít dữ liệu' : 'little data'),
    view.plan && view.conversion.method === 'rough' && (vi ? 'thô' : 'rough'),
  ].filter(Boolean).join(', ');
  return marks ? ` (${marks})` : '';
}

const noRange = (view: View, name: string, f: Forecast) =>
  `${name} ≥${usdText(view.lang, f.min.usd)} (${view.lang === 'vi' ? 'chưa đủ dữ liệu' : 'not enough data'})`;

/** Đang chạy: khoảng dự báo của lệnh. */
export function forecastPart(view: View, f: Forecast | null, bloated: boolean): string {
  if (!f) return '';
  const vi = view.lang === 'vi';
  const name = vi ? 'lệnh' : 'task';
  const grown = bloated ? (vi ? ' ⚠ phình' : ' ⚠ growing') : '';
  const range = rangeText(view, f);
  return range ? `${name} ${approx(range)}${marksOf(view, f)}${grown}` : `${noRange(view, name, f)}${grown}`;
}

/** Đang chờ người dùng gõ: lệnh tới có thể tốn bao nhiêu và còn lại bao nhiêu sau đó. */
export function waitingPart(view: View, f: Forecast | null, left: number | undefined): string {
  if (!f) return '';
  const vi = view.lang === 'vi';
  const name = `${vi ? 'lệnh tới' : 'next'}${f.group.type ? ` ${f.group.type}` : ''}`;
  const range = rangeText(view, f);
  if (!range) return noRange(view, name, f);
  const rest = afterText(view, f, left);
  return `${name} ${approx(range)}${rest ? ` · ${vi ? 'còn lại sau đó' : 'left after'} ${approx(rest)}` : ''}${marksOf(view, f)}`;
}

/** Lệnh lớn hoặc sắp cạn thì đổi màu; có thể vượt phần còn lại hoặc gần hết thì đỏ. */
export function levelOf(config: Config, view: View, f: Forecast | null, used: number | undefined, bloated = false): { level: Level; big: boolean } {
  const range = f ? percentRange(view, f) : null;
  const big = range ? bigCommand(config, range.hi, used) : null;
  const tone = used === undefined ? 'calm' : toneOf(config.muc_pin, 100 - used);
  const level: Level = big?.over || tone === 'critical' ? 'alert' : big || bloated || tone === 'low' ? 'warn' : 'normal';
  return { level, big: !!big };
}

/** Đọc phiên hiện tại (không ghi bản tóm tắt) và gộp với các phiên đã lưu. */
async function readData(store: string, transcript: string | undefined, samples: Sample[], projectsDir: string): Promise<Dataset> {
  const safePath = safeTranscript(transcript, projectsDir);
  let own: Digest[] = [];
  if (safePath) {
    try { own = digests(await readHistory(projectsDir, { sessionFiles: [safePath] })); } catch { /* chưa có file */ }
  }
  const ids = new Set(own.map((d) => d.session));
  return combine([...(await readDigests(store)).filter((d) => !ids.has(d.session)), ...own], samples);
}

/** Dự báo mới nhất của lệnh đang chạy, hoặc null nếu lệnh đó đã bị ngắt. */
function runningNow(config: Config, data: Dataset, mark: Mark): { f: Forecast | null; bloated: boolean } | null {
  const record = data.records.filter((r) => r.session === mark.session && r.start >= new Date(Date.parse(mark.time) - 60_000).toISOString()).pop();
  if (record?.interrupted) return null;
  let f = mark.forecast;
  // Lệnh đang chạy: dùng ý định agent ghi ở dòng tạm.
  const type = record && intentOf(draftLabel(record.labels)?.type);
  if (record && f) {
    const past = data.records.filter((r) => r.id !== record.id && r.start < record.start && learnable(r));
    const agents = record.agents.reduce((a, x) => a + x.usd, 0);
    f = running(past, mark.forecast, record.steps, agents, type, config.nhom_toi_thieu)
      ?? (type ? forecast(past, f.start, type, config.nhom_toi_thieu, bucketsOfRecord(record)) : f);
  }
  return { f, bloated: isBloated(config, data.conversion, mark.forecast, spentSince(data.turns, mark.session, mark.time)) };
}

async function sessionPart(store: string, config: Config, session: string, transcript: string | undefined, samples: Sample[], now: Date, projectsDir: string): Promise<{ text: string; level: Level }> {
  const state = await readState(store, session);
  const data = await readData(store, transcript ?? state.transcript, samples, projectsDir);
  const view = viewOf(config, data, now);
  const used = current(samples, 'fiveHour', now)?.used;
  const mark = state.mark;
  const live = mark && !state.done && now.getTime() - Date.parse(mark.time) <= STALE_MS ? runningNow(config, data, mark) : null;
  let f: Forecast | null, part: string, bloated = false;
  if (live) {
    ({ f, bloated } = live);
    part = forecastPart(view, f, bloated);
  } else {
    // Chỉ dựa vào ngữ cảnh hiện tại, lịch sử và việc tiếp theo mà dòng chốt gần nhất đề xuất.
    const last = data.records.filter((r) => r.session === session).pop();
    f = forecastFor({ data, config }, session, now.toISOString(), last && nextOf(last.labels));
    part = waitingPart(view, f, used === undefined ? undefined : Math.max(0, 100 - used));
  }
  const { level, big } = levelOf(config, view, f, used, bloated);
  const soon = outlookFor(data, session, now.toISOString());
  const compact = soon ? `${config.ngon_ngu === 'vi' ? 'sắp compact, sau đó' : 'compact soon, then'} ~${thousands(soon.after)}` : '';
  const shown = [part && big ? `⚠ ${part}` : part, compact].filter(Boolean).join(' · ');
  return { text: shown, level };
}

/** Nhận JSON của thanh trạng thái, ghi số hạn mức, trả về một dòng. Lỗi nào cũng vẫn trả về dòng. */
export async function statusLine(input: string, store: string, now: Date, color = !process.env.NO_COLOR, projectsDir = defaultProjectsDir()): Promise<string> {
  const config = await readConfig(store);
  const sample = parseStatus(input, now);
  let samples: Sample[] = sample ? [sample] : [];
  let failed = false;
  try {
    if (sample) await saveSample(store, sample);
    const saved = await readSamples(store);
    samples = sample ? [...saved, sample] : saved;
  } catch { failed = true; }
  let line = limitPart(config, samples, now);
  if (failed) line += config.ngon_ngu === 'vi' ? ' (không ghi được file)' : ' (cannot write file)';
  const used = current(samples, 'fiveHour', now)?.used;
  const tone = used === undefined ? 'calm' : toneOf(config.muc_pin, 100 - used);
  let level: Level = tone === 'critical' ? 'alert' : tone === 'low' ? 'warn' : 'normal';
  try {
    // Chỉ lấy mã phiên và đường dẫn file lịch sử; không giữ gì khác.
    const data = JSON.parse(input.replace(/^﻿/, ''));
    if (typeof data?.session_id === 'string') {
      const part = await sessionPart(store, config, data.session_id, typeof data.transcript_path === 'string' ? data.transcript_path : undefined, samples, now, projectsDir);
      if (part.text) { line += ` · ${part.text}`; level = part.level; }
    }
  } catch { /* không có phần dự báo thì thôi */ }
  return color ? `\u001b[${COLOR[level]}m${line}\u001b[0m` : line;
}
