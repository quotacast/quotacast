// Cài hoặc gỡ cấu hình statusLine của quotacast trong ~/.claude/settings.json.
// 100% cục bộ; tuyệt đối không ghi đè statusLine của công cụ khác và không làm hỏng file JSON lỗi.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Lang } from './messages.ts';

export interface StatusLineOptions {
  /** Đường dẫn file settings.json (mặc định ~/.claude/settings.json). */
  settingsFile?: string;
  /** Đường dẫn tuyệt đối tới src/cli.ts (mặc định suy ra từ chính file đang chạy). */
  cliPath?: string;
}

export interface StatusLineResult {
  ok: boolean;
  text: string;
}

export function defaultSettingsFile(): string {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), 'settings.json');
}

export function defaultCliPath(moduleUrl = import.meta.url): string {
  const target = moduleUrl.endsWith('.js') ? './cli.js' : './cli.ts';
  return fileURLToPath(new URL(target, moduleUrl));
}

/** Tạo chuỗi lệnh an toàn cho Windows, macOS và Linux (bọc ngoặc kép cho đường dẫn có khoảng trắng). */
export function buildStatusLineCommand(cliPath = defaultCliPath()): string {
  const normalized = cliPath.replace(/\\/g, '/').replace(/"/g, '\\"');
  return `node "${normalized}" log-quota`;
}

// Nhận diện đúng cấu hình statusLine của quotacast (trỏ tới cli.ts/cli.js kèm log-quota hoặc tên phụ ghi-han-muc).
const OWN_STATUSLINE = /^(?:"[^"]*node(?:\.exe)?"|node(?:\.exe)?)\s+(?:"[^"]*[\\/]?cli\.(?:ts|js)"|[^\s"]*[\\/]?cli\.(?:ts|js))\s+(?:log-quota|ghi-han-muc)(?:\s|$)/i;

export function isQuotacastStatusLine(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const cmd = (value as Record<string, unknown>).command;
  return typeof cmd === 'string' && OWN_STATUSLINE.test(cmd.trim());
}

type ReadOutcome =
  | { kind: 'ok'; data: Record<string, unknown>; existed: boolean }
  | { kind: 'invalid' };

async function readSettings(file: string): Promise<ReadOutcome> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { kind: 'ok', data: {}, existed: false };
    }
    throw error;
  }
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { kind: 'invalid' };
    return { kind: 'ok', data: parsed as Record<string, unknown>, existed: true };
  } catch {
    return { kind: 'invalid' };
  }
}

async function writeSettings(file: string, data: Record<string, unknown>): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  try {
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export async function setupStatusLine(lang: Lang, options: StatusLineOptions = {}): Promise<StatusLineResult> {
  const vi = lang === 'vi';
  const file = options.settingsFile ?? defaultSettingsFile();
  const command = buildStatusLineCommand(options.cliPath ?? defaultCliPath());
  const desired = { type: 'command', command };
  const snippet = `"statusLine": ${JSON.stringify(desired)}`;

  const loaded = await readSettings(file);
  if (loaded.kind === 'invalid') {
    return {
      ok: false,
      text: vi
        ? `Không thể đọc ${file}: file JSON không hợp lệ. Chưa sửa gì để tránh làm hỏng cấu hình của bạn.`
        : `Cannot read ${file}: invalid JSON. Left the file untouched to avoid corrupting your settings.`,
    };
  }

  const current = loaded.data.statusLine;
  if (current !== undefined) {
    if (!isQuotacastStatusLine(current)) {
      return {
        ok: false,
        text: vi
          ? `${file} đã có sẵn statusLine của công cụ khác nên quotacast không ghi đè. Nếu muốn chuyển sang quotacast, thay mục đó bằng:\n${snippet}`
          : `${file} already has a statusLine from another tool, so quotacast did not overwrite it. To switch manually, use:\n${snippet}`,
      };
    }
    const existing = current as Record<string, unknown>;
    if (existing.type === 'command' && existing.command === command) {
      return {
        ok: true,
        text: vi
          ? `statusLine của quotacast đã được cài đúng sẵn trong ${file}.`
          : `quotacast statusLine is already configured in ${file}.`,
      };
    }
    await writeSettings(file, { ...loaded.data, statusLine: desired });
    return {
      ok: true,
      text: vi
        ? `Đã cập nhật đường dẫn statusLine của quotacast trong ${file}.`
        : `Updated quotacast statusLine path in ${file}.`,
    };
  }

  await writeSettings(file, { ...loaded.data, statusLine: desired });
  return {
    ok: true,
    text: vi
      ? `Đã bật statusLine của quotacast trong ${file}. Khởi động lại phiên Claude Code nếu thanh trạng thái chưa tự hiện.`
      : `Configured quotacast statusLine in ${file}. Restart Claude Code if the status line does not appear right away.`,
  };
}

export async function removeStatusLine(lang: Lang, options: StatusLineOptions = {}): Promise<StatusLineResult> {
  const vi = lang === 'vi';
  const file = options.settingsFile ?? defaultSettingsFile();

  const loaded = await readSettings(file);
  if (loaded.kind === 'invalid') {
    return {
      ok: false,
      text: vi
        ? `Không thể đọc ${file}: file JSON không hợp lệ. Chưa sửa gì để tránh làm hỏng cấu hình của bạn.`
        : `Cannot read ${file}: invalid JSON. Left the file untouched to avoid corrupting your settings.`,
    };
  }

  if (!loaded.existed || loaded.data.statusLine === undefined) {
    return {
      ok: true,
      text: vi
        ? `Không tìm thấy cấu hình statusLine nào trong ${file}.`
        : `No statusLine setting found in ${file}.`,
    };
  }

  if (!isQuotacastStatusLine(loaded.data.statusLine)) {
    return {
      ok: false,
      text: vi
        ? `statusLine hiện tại trong ${file} không phải của quotacast nên không xóa.`
        : `The current statusLine in ${file} belongs to another tool, so quotacast left it untouched.`,
    };
  }

  const next = { ...loaded.data };
  delete next.statusLine;
  await writeSettings(file, next);
  return {
    ok: true,
    text: vi
      ? `Đã gỡ statusLine của quotacast khỏi ${file}.`
      : `Removed quotacast statusLine from ${file}.`,
  };
}
