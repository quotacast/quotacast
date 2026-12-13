// Tín hiệu từ lời giao việc. Quy tắc riêng tư: đọc trong bộ nhớ, chỉ trả về CON SỐ và có/không.
export interface Signals {
  /** Số ký tự. */
  chars: number;
  /** Số tên file khác nhau được nhắc tới. */
  files: number;
  /** Có dấu hiệu dán lỗi hoặc log. */
  hasLog: boolean;
  /** Ngôn ngữ chính, chỉ là mã. */
  lang?: 'vi' | 'en';
}

const FILE_NAME = /[\p{L}\p{N}_-]+\.(?:tsx?|jsx?|mjs|cjs|jsonl?|md|py|s?css|html|ya?ml|toml|csv|txt|sh|ps1|go|rs|java|kt|swift|cpp|cs|php|rb|sql|vue|svelte|png|jpe?g|svg|pdf|docx|xlsx)(?![\p{L}\p{N}_])/giu;

// Chỉ bắt dạng đặc trưng của log máy in ra, không bắt câu văn kiểu "sửa lỗi giúp tôi".
const LOG_MARKS: RegExp[] = [
  /^\s+at .+:\d+:\d+\)?\s*$/m,
  /Traceback \(most recent call last\)/,
  /\b[A-Z][A-Za-z]*(?:Error|Exception)\b/,
  /^\s*(?:error|Error|ERROR|fatal|FATAL)\b[^\n]{0,40}:/m,
  /npm (?:ERR!|error)/,
  /\berror TS\d+/,
  /^\[?\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/m,
];

// Chữ cái chỉ tiếng Việt mới có.
const VIETNAMESE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
/** Từ chừng này phần số từ có dấu tiếng Việt thì coi là tiếng Việt. */
const VI_SHARE = 0.15;
/** Chỉ xét phần đầu: đoạn dán dài phía sau không phải lời của người gửi. */
const HEAD = 2000;

export function languageOf(text: string): 'vi' | 'en' | undefined {
  const words = text.slice(0, HEAD).normalize('NFC').match(/\p{L}+/gu);
  if (!words) return undefined;
  return words.filter((w) => VIETNAMESE.test(w)).length / words.length >= VI_SHARE ? 'vi' : 'en';
}

/** Giới hạn độ dài chuỗi trước khi chạy regex tìm tên file / dấu hiệu log. */
const MAX_SCAN = 32_000;

export function readSignals(content: unknown): Signals {
  const raw = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((b: any) => (b?.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n')
      : '';
  const text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  const sample = text.slice(0, MAX_SCAN);
  const lang = languageOf(text);
  return {
    ...(lang && { lang }),
    chars: text.length,
    files: new Set((sample.match(FILE_NAME) ?? []).map((f) => f.toLowerCase())).size,
    hasLog: LOG_MARKS.some((mark) => mark.test(sample)),
  };
}
