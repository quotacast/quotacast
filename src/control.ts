// Lệnh điều khiển: dùng chung cho dòng lệnh và cho "/tf ..." gõ trong Claude Code. Chạy hoàn toàn trên máy.
import { clean, configFile, readConfig, type Config } from './config.ts';
import { labelStats, labelText } from './label-stats.ts';
import { limitReport, readSamples } from './limits.ts';
import { loadDataset, readJson, scrubStore, writeJson } from './store.ts';
import { resetIds, showText } from './telemetry.ts';
import { defaultProjectsDir } from './history.ts';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { measureReal, projectDirName, realText } from './overhead-real.ts';
import { ruleSection } from './overhead.ts';
import { removeStatusLine, setupStatusLine, type StatusLineOptions } from './setup-statusline.ts';

/** Tên tiếng Anh → tên lưu trong file cấu hình. Tên tiếng Việt vẫn dùng được. */
export const KEYS: Record<string, keyof Config> = {
  'language': 'ngon_ngu', 'big-command': 'nguong_lenh_lon', 'battery': 'muc_pin', 'bloat-points': 'phinh_diem',
  'bloat-ratio': 'phinh_ty_le', 'dont-ask': 'dung_hoi_toi', 'resend-minutes': 'gui_lai_trong_phut',
  'label-reminder': 'nhac_nhan', 'label-always': 'nhac_moi_lenh', 'label-retry': 'bo_sung_nhan', 'group-min': 'nhom_toi_thieu',
  'telemetry': 'telemetry', 'save-text': 'luu_chu',
};

/** Tên tiếng Việt cũ là tên phụ. */
export const ALIASES: Record<string, string> = { 'cau-hinh': 'config', 'nhan': 'labels', 'han-muc': 'quota', 'ghi-han-muc': 'log-quota' };

export interface Result { ok: boolean; text: string }

function parseValue(key: keyof Config, raw: string): unknown {
  if (raw === 'on') return true;
  if (raw === 'off') return key === 'muc_pin' ? [] : false;
  if (key === 'muc_pin' && /^\d+(,\d+)*$/.test(raw)) return raw.split(',').map(Number);
  try { return JSON.parse(raw); } catch { return raw; }
}

const listing = (config: Config) => Object.entries(KEYS)
  .map(([english, key]) => `  ${english.padEnd(15)} = ${JSON.stringify(config[key]).padEnd(8)} (${key})`).join('\n');

const NAMES: Record<keyof Config, [string, string]> = {
  ngon_ngu: ['ngôn ngữ', 'language'], nguong_lenh_lon: ['ngưỡng lệnh lớn', 'big-command threshold'],
  muc_pin: ['mức báo pin yếu', 'battery warning levels'], phinh_diem: ['ngưỡng phình theo điểm %', 'bloat threshold in points'],
  phinh_ty_le: ['ngưỡng phình theo tỷ lệ', 'bloat threshold ratio'], dung_hoi_toi: ['chế độ "đừng hỏi tôi"', '"do not ask" mode'],
  gui_lai_trong_phut: ['số phút được gửi lại', 'resend window in minutes'], nhac_nhan: ['việc nhắc gắn nhãn', 'label reminder'],
  nhac_moi_lenh: ['việc nhắc nhãn ở mọi lệnh', 'label reminder on every command'],
  bo_sung_nhan: ['việc yêu cầu bổ sung nhãn', 'label retry'], nhom_toi_thieu: ['số lệnh tối thiểu mỗi nhóm', 'minimum group size'],
  telemetry: ['telemetry (số liệu không nội dung)', 'telemetry'], luu_chu: ['lưu chữ trên máy (save-text)', 'local text saving (save-text)'],
};

/** Một câu ngắn xác nhận giá trị vừa đổi. */
function changed(config: Config, key: keyof Config): string {
  const vi = config.ngon_ngu === 'vi';
  const name = NAMES[key][vi ? 0 : 1], value = config[key];
  const off = value === false || (Array.isArray(value) && !value.length);
  if (off || value === true) return vi ? `Đã ${off ? 'tắt' : 'bật'} ${name}.` : `Turned ${off ? 'off' : 'on'} the ${name}.`;
  const shown = Array.isArray(value) ? value.join(', ')
    : key === 'ngon_ngu' ? (vi ? 'tiếng Việt' : 'English')
    : vi ? String(value).replace('.', ',') : String(value);
  return vi ? `Đã đổi ${name} thành ${shown}.` : `Changed the ${name} to ${shown}.`;
}

/** Trả về khóa vừa đổi, hoặc null nếu khóa hay giá trị không hợp lệ. */
async function setValue(store: string, change: string): Promise<keyof Config | null> {
  const at = change.indexOf('=');
  if (at < 1) return null;
  const name = change.slice(0, at).trim();
  const key = Object.hasOwn(KEYS, name) ? KEYS[name] : Object.values(KEYS).find((k) => k === name);
  if (!key) return null;
  const value = parseValue(key, change.slice(at + 1).trim());
  const saved = await readJson<Record<string, unknown>>(configFile(store), {});
  const next = { ...saved, [key]: value };
  if (JSON.stringify(clean(next)[key]) !== JSON.stringify(value)) return null;
  await writeJson(configFile(store), next);
  return key;
}

export function help(lang: Config['ngon_ngu']): string {
  return lang === 'vi'
    ? 'Lệnh: dont-ask on|off · config · config <khóa>=<giá trị> (ví dụ big-command=0.25) · labels · quota · overhead [số ngày] · setup-statusline · remove-statusline · telemetry show|reset-id'
    : 'Commands: dont-ask on|off · config · config <key>=<value> (e.g. big-command=0.25) · labels · quota · overhead [days] · setup-statusline · remove-statusline · telemetry show|reset-id';
}

export async function runControl(words: string[], store: string, now: Date, options: StatusLineOptions = {}): Promise<Result> {
  const [first = '', ...rest] = words;
  const command = Object.hasOwn(ALIASES, first) ? ALIASES[first]! : first;
  let config = await readConfig(store);
  const vi = () => config.ngon_ngu === 'vi';
  const invalid = () => ({ ok: false, text: `${vi() ? 'Không hiểu lệnh, mục hoặc giá trị.' : 'Unknown command, key or value.'} ${help(config.ngon_ngu)}` });

  if (command === 'dont-ask') {
    const wanted = rest[0];
    if (wanted !== 'on' && wanted !== 'off') return invalid();
    await setValue(store, `dont-ask=${wanted}`);
    const on = wanted === 'on';
    return { ok: true, text: vi()
      ? (on ? 'Đã bật "đừng hỏi tôi": không chặn lệnh nào nữa. Bật lại việc hỏi: /tf dont-ask off' : 'Đã tắt "đừng hỏi tôi": sẽ hỏi lại khi lệnh có thể vượt phần hạn mức còn lại.')
      : (on ? '"Do not ask" is on: no command will be blocked. To be asked again: /tf dont-ask off' : '"Do not ask" is off: you will be asked when a command may exceed the remaining limit.') };
  }
  if (command === 'config') {
    if (rest.length) {
      const key = await setValue(store, rest.join(''));
      if (!key) return invalid();
      if (key === 'luu_chu' && !(await readConfig(store)).luu_chu) await scrubStore(store);
      return { ok: true, text: changed(await readConfig(store), key) };
    }
    return { ok: true, text: `${configFile(store)}\n${listing(config)}` };
  }
  if (command === 'labels') {
    const records = (await loadDataset(store)).records;
    const name = rest[0]?.toLowerCase();
    return { ok: true, text: labelText(labelStats(name ? records.filter((r) => r.project.toLowerCase().includes(name)) : records), config.ngon_ngu) };
  }
  if (command === 'telemetry') {
    if (rest[0] === 'reset-id') {
      await resetIds(store);
      return { ok: true, text: vi() ? 'Đã đổi mã máy và các mã khu vực.' : 'Machine id and area codes were reset.' };
    }
    if (rest.length && rest[0] !== 'show') return invalid();
    return { ok: true, text: await showText(store, config, Number(rest[1] ?? 1) || 1) };
  }
  if (command === 'overhead') {
    // Chi phí thật của công cụ trong N ngày gần nhất (mặc định 7) ở dự án hiện tại, hoặc từ một mốc ISO.
    const arg = rest[0] ?? '7';
    let since: string;
    if (/^\d{4}-\d{2}-\d{2}/.test(arg)) {
      const ms = Date.parse(arg);
      if (!Number.isFinite(ms)) return invalid();
      since = new Date(ms).toISOString();
    } else {
      const days = Number(arg);
      if (!Number.isFinite(days) || days <= 0) return invalid();
      since = new Date(now.getTime() - days * 86_400_000).toISOString();
    }
    const cwd = process.cwd();
    const rule = ruleSection(await readFile(path.join(cwd, 'CLAUDE.md'), 'utf8').catch(() => ''));
    return { ok: true, text: realText(await measureReal(path.join(defaultProjectsDir(), projectDirName(cwd)), since, rule), config.ngon_ngu) };
  }
  if (command === 'quota') return { ok: true, text: limitReport(await readSamples(store), now, config.ngon_ngu) };
  if (command === 'setup-statusline') return rest.length ? invalid() : setupStatusLine(config.ngon_ngu, options);
  if (command === 'remove-statusline') return rest.length ? invalid() : removeStatusLine(config.ngon_ngu, options);
  return invalid();
}

/** Một lời gửi chỉ gồm đúng một dòng bắt đầu bằng /tf thì là lệnh điều khiển. Trả về các từ sau /tf. */
export function controlLine(prompt: string): string[] | null {
  const match = /^\/tf(?:[ \t]+([^\r\n]*))?$/.exec(prompt.trim());
  return match ? (match[1]?.trim().split(/\s+/).filter(Boolean) ?? []) : null;
}
