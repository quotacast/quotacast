// Mọi thông báo cho người dùng, hai ngôn ngữ. Với người dùng gói, mọi số % là % của TỔNG hạn mức 5 giờ.
import type { Config } from './config.ts';
import type { CompactOutlook, Forecast } from './forecast.ts';
import { MIN_ROUGH, toPercent, type Conversion } from './percent.ts';

export type Lang = Config['ngon_ngu'];

/** Cách hiện số: người dùng gói (có % hạn mức) thấy %, người dùng API thấy USD. */
export interface View { lang: Lang; plan: boolean; conversion: Conversion; minGroup: number }

/** Mức còn lại quyết định giọng: calm còn nhiều, low sắp thấp, critical sắp cạn. */
export type Tone = 'calm' | 'low' | 'critical';
export function toneOf(levels: number[], left: number): Tone {
  if (!levels.length || left > Math.max(...levels)) return 'calm';
  return left > Math.min(...levels) ? 'low' : 'critical';
}

const number = (lang: Lang, v: number, digits: number) => {
  const s = v.toFixed(digits);
  return lang === 'vi' ? s.replace('.', ',') : s;
};
const under = (lang: Lang) => (lang === 'vi' ? 'dưới 0,1' : 'under 0.1');
const percentValue = (lang: Lang, v: number) => (v < 0.1 ? under(lang) : number(lang, v, v < 10 ? 1 : 0));
export const percentText = (lang: Lang, v: number) => `${percentValue(lang, v)}%`;
/** Khoảng %: "1,2–9,5%", "dưới 0,1–0,4%", hoặc "dưới 0,1%" khi cả hai cận đều rất nhỏ. */
export const percentSpan = (lang: Lang, lo: number, hi: number) =>
  (hi < 0.1 ? percentText(lang, hi) : `${percentValue(lang, lo)}–${percentText(lang, hi)}`);
/** Thêm "~" trước con số; "dưới 0,1%" thì không cần. */
export const approx = (range: string) => (/^[\d$]/.test(range) ? `~${range}` : range);
export const usdText = (lang: Lang, v: number) => (lang === 'vi' ? `${number(lang, v, v < 0.1 ? 3 : 2)} USD` : `$${number(lang, v, v < 0.1 ? 3 : 2)}`);

/** Khoảng dự báo bằng % tổng hạn mức, hoặc null nếu chưa có khoảng hay chưa quy đổi được. */
export function percentRange(view: View, f: Forecast): { lo: number; hi: number } | null {
  if (!view.plan || !f.lo || !f.hi) return null;
  const lo = toPercent(view.conversion, f.lo.usd, f.lo.mix), hi = toPercent(view.conversion, f.hi.usd, f.hi.mix);
  return lo === null || hi === null ? null : { lo, hi };
}

/** Khoảng dự báo, ngắn: "1,2–9,5%" hoặc "0,05–0,40 USD". null nếu chưa có khoảng hoặc chưa quy đổi được %. */
export function rangeText(view: View, f: Forecast): string | null {
  if (!f.lo || !f.hi) return null;
  if (!view.plan) {
    return view.lang === 'vi'
      ? `${number(view.lang, f.lo.usd, 2)}–${number(view.lang, f.hi.usd, 2)} USD`
      : `$${number(view.lang, f.lo.usd, 2)}–${number(view.lang, f.hi.usd, 2)}`;
  }
  const r = percentRange(view, f);
  return r && percentSpan(view.lang, r.lo, r.hi);
}

/** Phần còn lại sau lệnh: "62–68%". null nếu không biết % hiện tại hoặc không có khoảng %. */
export function afterText(view: View, f: Forecast, left: number | undefined): string | null {
  const r = percentRange(view, f);
  if (!r || left === undefined) return null;
  const value = (v: number) => (v <= 0 ? '0' : percentValue(view.lang, v));
  const lo = value(left - r.hi), hi = value(left - r.lo);
  return `${lo === hi ? lo : `${lo}–${hi}`}%`;
}

const after = (view: View, f: Forecast, left: number | undefined) => {
  const t = afterText(view, f, left);
  return t === null ? '' : view.lang === 'vi' ? `; còn lại sau đó khoảng ${t}` : `; about ${t} left afterwards`;
};

/** Ghi chú về độ chắc chắn; chuỗi rỗng nếu không có gì phải dè dặt. */
export function caveats(view: View, f: Forecast): string {
  const vi = view.lang === 'vi', out: string[] = [];
  if (f.status !== 'ok') out.push(vi ? 'chưa đủ dữ liệu, khoảng rộng' : 'not enough data, wide range');
  if (f.group.type && f.group.used !== 'type') {
    const instead = f.group.used === 'parent' ? (vi ? `nhóm ${f.group.parent}` : `group ${f.group.parent}`) : (vi ? 'số chung' : 'all');
    out.push(vi ? `nhóm ${f.group.type}: ${f.group.typeCount}/${view.minGroup} lệnh, tạm dùng ${instead}`
      : `group ${f.group.type}: ${f.group.typeCount}/${view.minGroup} commands, using ${instead}`);
  }
  if (view.plan && view.conversion.method === 'rough') out.push(vi ? '% quy đổi thô' : 'rough % conversion');
  return out.join('; ');
}

export function forecastSentence(view: View, f: Forecast, left?: number): string {
  const range = rangeText(view, f);
  const vi = view.lang === 'vi';
  if (!range) {
    const why = !f.lo
      ? (vi ? 'chưa đủ dữ liệu để đưa ra khoảng' : 'not enough data for a range')
      : (vi ? `chưa đủ dữ liệu quy đổi ra % (${view.conversion.points}/${MIN_ROUGH} điểm)` : `not enough data to convert to % (${view.conversion.points}/${MIN_ROUGH} points)`);
    return `${why}; ${vi ? 'tối thiểu' : 'at least'} ${usdText(view.lang, f.min.usd)}${vi ? ' quy đổi' : ''}`;
  }
  const note = caveats(view, f);
  const unit = view.plan ? (vi ? ' hạn mức 5 giờ' : ' of the 5-hour limit') : '';
  return `${approx(range)}${unit}${after(view, f, left)}${note ? ` (${note})` : ''}`;
}

const TAG = '[token-forecast]';
/** Token gọn: "235k". */
export const thousands = (v: number) => `${Math.round(v / 1000)}k`;
const opening = (lang: Lang, tone: Tone) => (tone === 'critical'
  ? (lang === 'vi' ? '⚠ SẮP CẠN. ' : '⚠ ALMOST OUT. ')
  : tone === 'low' ? (lang === 'vi' ? 'Lưu ý: hạn mức đang thấp. ' : 'Heads up: the limit is getting low. ') : '');
const leftNow = (lang: Lang, left: number | undefined) => (left === undefined ? ''
  : lang === 'vi' ? ` Hạn mức 5 giờ còn khoảng ${percentText(lang, left)}.` : ` About ${percentText(lang, left)} of the 5-hour limit left.`);

export const text = {
  compactSoon: (lang: Lang, c: CompactOutlook) => (lang === 'vi'
    ? `${TAG} Ngữ cảnh ${thousands(c.context)}, gần ngưỡng tự compact (khoảng ${thousands(c.threshold)}). Sau compact, ngữ cảnh đầu lệnh khoảng ${thousands(c.after)}.`
    : `${TAG} Context ${thousands(c.context)} is near the auto-compact point (about ${thousands(c.threshold)}). After compacting, a command starts at about ${thousands(c.after)}.`),
  quote: (view: View, type: string, f: Forecast, left: number | undefined, tone: Tone) => (view.lang === 'vi'
    ? `${TAG} ${opening(view.lang, tone)}Việc tiếp theo được đề xuất (${type}): dự kiến ${forecastSentence(view, f, left)}.`
    : `${TAG} ${opening(view.lang, tone)}Proposed next task (${type}): expected ${forecastSentence(view, f, left)}.`),
  battery: (lang: Lang, left: number, reset: string, tone: Tone) => (lang === 'vi'
    ? `${TAG} ${tone === 'critical' ? '⚠ SẮP CẠN: ' : 'Để bạn biết: '}hạn mức 5 giờ còn ${percentText(lang, left)} (đặt lại ${reset}). Tắt báo này, gõ: /tf config battery=off`
    : `${TAG} ${tone === 'critical' ? '⚠ ALMOST OUT: ' : 'Just so you know: '}${percentText(lang, left)} of the 5-hour limit left (resets ${reset}). To turn this off, type: /tf config battery=off`),
  /** Chỉ dùng khi cận trên vượt quá phần còn lại. */
  block: (view: View, f: Forecast, left: number, tone: Tone) => (view.lang === 'vi'
    ? `${TAG} ${opening(view.lang, tone)}Lệnh này có thể tốn ${forecastSentence(view, f, left)}. Hiện còn ${percentText(view.lang, left)}, nên có thể không đủ để chạy hết.\nMuốn chạy: gửi lại đúng lệnh vừa rồi (mũi tên lên rồi Enter).\nMuốn thôi hỏi, gõ: /tf dont-ask on`
    : `${TAG} ${opening(view.lang, tone)}This command may use ${forecastSentence(view, f, left)}. ${percentText(view.lang, left)} is left now, so it may not finish.\nTo run it: send the exact same prompt again (arrow up, Enter).\nTo stop being asked, type: /tf dont-ask on`),
  overNoAsk: (view: View, f: Forecast, left: number, tone: Tone) => (view.lang === 'vi'
    ? `${TAG} ${opening(view.lang, tone)}Lệnh này có thể tốn ${forecastSentence(view, f, left)}; hiện còn ${percentText(view.lang, left)}. Muốn được hỏi lại, gõ: /tf dont-ask off`
    : `${TAG} ${opening(view.lang, tone)}This command may use ${forecastSentence(view, f, left)}; ${percentText(view.lang, left)} left now. To be asked again, type: /tf dont-ask off`),
  bloat: (lang: Lang, spent: string, upper: string, left: number | undefined, tone: Tone, reason?: string) => (lang === 'vi'
    ? `${TAG} ${opening(lang, tone)}Việc này đang lớn hơn dự tính: đã tiêu ${spent}, cận trên lúc đầu là ${upper}.${leftNow(lang, left)}${reason ? ` Lý do agent ghi: ${reason}.` : ''}`
    : `${TAG} ${opening(lang, tone)}This task is larger than expected: ${spent} used, initial upper estimate ${upper}.${leftNow(lang, left)}${reason ? ` Agent's reason: ${reason}.` : ''}`),
  bloatSaid: (lang: Lang, reason: string, left: number | undefined, tone: Tone) => (lang === 'vi'
    ? `${TAG} ${opening(lang, tone)}Agent báo việc nặng hơn dự tính: ${reason}.${leftNow(lang, left)}`
    : `${TAG} ${opening(lang, tone)}The agent reports this task is heavier than expected: ${reason}.${leftNow(lang, left)}`),
};
