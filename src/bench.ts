// Nhận diện và tách dữ liệu bài test (bench) khỏi lịch sử thật khi học dự báo.
// 100% cục bộ, không đoán từ nội dung câu lệnh: chỉ dựa vào cờ môi trường/CLI, thẻ bench hoặc tên thư mục bench chuẩn.

/** Biến môi trường gắn thẻ phiên chạy bài test (`QUOTACAST_BENCH=1` hoặc `true`). */
export const BENCH_ENV = 'QUOTACAST_BENCH';

/** Tên file đánh dấu tùy chọn đặt trong thư mục hội thoại Antigravity để tách riêng phiên bench. */
export const BENCH_MARKER_FILE = '.quotacast-bench';

// Khớp các thư mục/phiên dành riêng cho bài test chuẩn (tf-bench, bench, bench-1A, bench-2T, plugin-test...).
// KHÔNG khớp dự án thật hay nhãn `topic=bench` khi đang phát triển công cụ.
const BENCH_NAME = /(?:^|[-_\\/])(?:tf-bench|bench(?:-[0-9a-z]+)?|plugin-test)$/i;

export function isBenchEnv(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env[BENCH_ENV]?.trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

export function isBenchName(name: string | undefined): boolean {
  return !!name && BENCH_NAME.test(name.trim());
}

export interface BenchLike {
  project?: string;
  session?: string;
  bench?: boolean;
}

/** Một bản ghi được coi là dữ liệu bài test nếu gắn cờ `bench: true` hoặc thuộc thư mục/phiên bench. */
export function isBenchRecord(r: BenchLike): boolean {
  return r.bench === true || isBenchName(r.project) || isBenchName(r.session);
}

/** Loại bỏ dữ liệu bài test khỏi tập học dự báo theo mặc định (trừ khi bật `includeBench`). */
export function filterRealRecords<T extends BenchLike>(records: T[], includeBench = false): T[] {
  return includeBench ? records : records.filter((r) => !isBenchRecord(r));
}
