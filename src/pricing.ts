// Giá API công khai, USD cho 1 triệu token. Dùng để quy đổi, KHÔNG phải tiền gói Pro.
// Nguồn Claude: https://platform.claude.com/docs/en/about-claude/pricing (đọc ngày 2026-12-03)
// Nguồn Gemini: https://ai.google.dev/gemini-api/docs/pricing (đọc ngày 2026-12-13)
import type { Usage } from './types.ts';

export interface Price { input: number; write5m: number; write1h: number; read: number; output: number }

const p = (input: number, write5m: number, write1h: number, read: number, output: number): Price =>
  ({ input, write5m, write1h, read, output });

/** Mô hình Gemini không tính phụ phí ghi đệm riêng: ghi đệm (nếu có) tính bằng giá đầu vào. */
const g = (input: number, read: number, output: number): Price => p(input, input, input, read, output);

const PRICES: Record<string, Price> = {
  'claude-fable-5-2': p(8, 10, 16, 0.2, 40),
  'claude-fable-5-1': p(10, 12.5, 20, 0.25, 50),
  'claude-fable-5': p(10, 12.5, 20, 1, 50),
  'claude-opus-5-5': p(4, 5, 8, 0.2, 20),
  'claude-opus-5': p(5, 6.25, 10, 0.5, 25),
  'claude-opus-4-8': p(5, 6.25, 10, 0.5, 25),
  'claude-opus-4-7': p(5, 6.25, 10, 0.5, 25),
  'claude-opus-4-6': p(5, 6.25, 10, 0.5, 25),
  'claude-opus-4-5': p(5, 6.25, 10, 0.5, 25),
  'claude-sonnet-5-5': p(2, 2.5, 4, 0.1, 10),
  'claude-sonnet-5': p(2, 2.5, 4, 0.2, 10),
  'claude-sonnet-4-6': p(3, 3.75, 6, 0.3, 15),
  'claude-haiku-5-5': p(0.1, 0.125, 0.2, 0.01, 0.5),
  'claude-haiku-4-5': p(1, 1.25, 2, 0.1, 5),
  // Gemini API công khai (bậc ngữ cảnh chuẩn <= 200k token; mô hình chưa có giá công khai sẽ để trống).
  'gemini-2.5-pro': g(1.25, 0.125, 10),
  'gemini-2.5-flash': g(0.3, 0.03, 2.5),
  'gemini-2.5-flash-lite': g(0.1, 0.01, 0.4),
  'gemini-3-pro-preview': g(2, 0.2, 12),
  'gemini-3-pro': g(2, 0.2, 12),
  'gemini-3-flash-preview': g(0.5, 0.05, 3),
  'gemini-3-flash': g(0.5, 0.05, 3),
};

/** Mã mô hình đã biết (dùng làm tập mã cho dữ liệu gửi đi). */
export const MODELS: readonly string[] = Object.keys(PRICES);

// Haiku 5.5: yêu cầu có đầu vào trên 100 nghìn token tính giá cao hơn.
const HAIKU_55_LONG = p(0.5, 0.625, 1, 0.05, 2.5);
// Gemini Pro: yêu cầu có ngữ cảnh trên 200 nghìn token tính giá cao hơn.
const GEMINI_LONG: Record<string, Price> = {
  'gemini-2.5-pro': g(2.5, 0.25, 15),
  'gemini-3-pro-preview': g(4, 0.4, 18),
  'gemini-3-pro': g(4, 0.4, 18),
};

const FAST_MULTIPLIER: Record<string, number> = {
  'claude-fable-5-2': 2, 'claude-opus-5-5': 2, 'claude-opus-5': 2,
};

const WEB_SEARCH_USD = 0.01;

/** Bảng giá (USD cho 1 triệu token) của một mô hình, hoặc undefined nếu chưa biết. */
export function priceOf(model: string): Price | undefined {
  const id = model.replace(/-\d{8}$/, '');
  return Object.hasOwn(PRICES, id) ? PRICES[id] : undefined;
}

/** Trả về null nếu chưa biết giá của mô hình: không đoán. */
export function costUSD(model: string, u: Usage, fast: boolean): number | null {
  const id = model.replace(/-\d{8}$/, '');
  let price = priceOf(id);
  if (!price) return null;
  const context = u.input + u.write5m + u.write1h + u.read;
  if (id === 'claude-haiku-5-5' && context > 100_000) price = HAIKU_55_LONG;
  else if (Object.hasOwn(GEMINI_LONG, id) && context > 200_000) price = GEMINI_LONG[id]!;
  const tokens = u.input * price.input + u.output * price.output + u.read * price.read +
    u.write5m * price.write5m + u.write1h * price.write1h;
  const multiplier = fast ? (FAST_MULTIPLIER[id] ?? 1) : 1;
  return (tokens * multiplier) / 1_000_000 + u.webSearches * WEB_SEARCH_USD;
}
