// Dữ liệu sẽ gửi đi SAU NÀY phải qua file này. Hiện chưa có chỗ nào gửi gì lên mạng.
// DANH SÁCH TRẮNG: chỉ trường khai dưới đây mới ra được, mỗi trường chỉ nhận số (đã làm tròn) hoặc mã trong tập cố định.
// Không có luật nào nhận chữ tự do: tên phiên, recap, đường dẫn, tên file, tên hàm, tên dự án không thể lọt.
import { INTERACTIONS, TYPES } from './labels.ts';
import { MODELS } from './pricing.ts';

type Rule = (value: unknown) => unknown;

/** Số không âm, làm tròn còn 2 chữ số có nghĩa để khó dò ngược. */
const number: Rule = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Number(v.toPrecision(2)) : undefined);
/** Mã trong tập cố định; chuỗi lạ thành "khac". */
const oneOf = (codes: readonly string[]): Rule => (v) => (typeof v !== 'string' ? undefined : codes.includes(v) ? v : 'khac');
/** Mã ngẫu nhiên do công cụ sinh ra, đúng khuôn. */
const random = (shape: RegExp): Rule => (v) => (typeof v === 'string' && shape.test(v) ? v : undefined);
const list = (rule: Rule): Rule => (v) => (Array.isArray(v) ? v.map(rule).filter((x) => x !== undefined) : undefined);
const object = (fields: Record<string, Rule>): Rule => (v) => {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(fields)) {
    const kept = Object.hasOwn(v, key) ? rule((v as Record<string, unknown>)[key]) : undefined;
    if (kept !== undefined) out[key] = kept;
  }
  return out;
};
const numbers = (...names: string[]) => Object.fromEntries(names.map((n) => [n, number]));

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const LANGS = ['vi', 'en'] as const;
export const INTENTS = [...TYPES, 'chua-ro-y-dinh'] as const;
export const PLANS = ['goi', 'khong-ro'] as const;
export const FORMAT = 'tf-1';
export const MACHINE_CODE = /^m-[0-9a-f]{16}$/;
export const AREA_CODE = /^k-[0-9a-f]{8}$/;

const model: Rule = (v) => oneOf(MODELS)(typeof v === 'string' ? v.replace(/-\d{8}$/, '') : v);

export const RECORD_FIELDS: Record<string, Rule> = {
  // A. Biết trước khi chạy
  model, effort: oneOf(EFFORTS), lang: oneOf(LANGS), intent: oneOf(INTENTS), interaction: oneOf(INTERACTIONS),
  ...numbers('c0', 'tools', 'mcpTools', 'mcpServers', 'toolTokens', 'images', 'idleSec', 'quotaPct', 'prevN', 'prevUsd'),
  // B. Biết sau khi chạy
  steps: list(object(numbers('input', 'output', 'read', 'write', 'calls'))),
  ...numbers('n', 'delta', 'parallelMax', 'parallelMean', 'cacheMisses', 'compacts', 'subagents', 'webCalls',
    'filesRead', 'filesEdited', 'filesCreated', 'readSize', 'editSize', 'shellRuns', 'errors', 'durationSec'),
  // C. Kiểm tra
  ...numbers('usd', 'forecastLoUsd', 'forecastHiUsd'),
  areas: list(random(AREA_CODE)),
};

export const PAYLOAD_FIELDS: Record<string, Rule> = {
  format: oneOf([FORMAT]), machine: random(MACHINE_CODE), plan: oneOf(PLANS), ownCostShare: number,
  records: list(object(RECORD_FIELDS)),
};

/** Cửa duy nhất cho dữ liệu ra ngoài: dựng lại từ đầu theo danh sách trắng. */
export const outgoing = (raw: unknown): Record<string, unknown> => object(PAYLOAD_FIELDS)(raw) as Record<string, unknown>;
