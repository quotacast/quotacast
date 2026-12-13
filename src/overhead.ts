// Chi phí của chính công cụ, tính bằng token. Đây là ƯỚC TÍNH mô phỏng trên các lệnh cũ:
// độ dài chữ chèn vào quy ra token theo số ký tự, rồi tính tiền theo đúng cơ chế đệm.
import { REMINDER } from './hooks.ts';
import { nextOf } from './labels.ts';
import { labelStats } from './label-stats.ts';
import type { Dataset } from './store.ts';
import { quantile } from './backtest.ts';
import { priceOf } from './pricing.ts';
import type { CommandRecord } from './records.ts';

/** Không có bộ đếm token trên máy: ước lượng 3 ký tự một token. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3);

const TAM = '[tf] tam: type=explore topic=forecast';
const CHOT = '[tf] chot: bao_gia_tiep=change';
const RETRY_REASON = 250;
const RETRY_OUTPUT = 'x'.repeat(60);
/** Cách cũ (trước đợt 1), giữ lại để so trước và sau. */
const OLD_REMINDER = '[tf] tam+chot (CLAUDE.md)';
const OLD_LABELS = '[tf] tam: type=data-analysis topic=forecast\n[tf] chot: type=data-analysis topic=forecast';

export interface Policy {
  reminder: string;
  /** Phần lệnh bị chèn dòng nhắc. */
  remindShare: number;
  /** Số token nhãn agent viết ra ở một lệnh. */
  labelTokens: number;
  /** Nhãn chỉ viết ở lệnh có dùng công cụ, hay ở mọi lệnh. */
  labelsOn: 'tools' | 'all';
  /** Phần lệnh phải chạy thêm một bước để bổ sung nhãn. */
  retryRate: number;
}

export const oldPolicy = (missing: number): Policy =>
  ({ reminder: OLD_REMINDER, remindShare: 1, labelTokens: estimateTokens(OLD_LABELS), labelsOn: 'tools', retryRate: missing });
/** `missing`: phần lệnh thiếu dòng tạm (lệnh kế tiếp bị nhắc). `proposals`: phần lệnh có dòng chốt báo giá. */
export const newPolicy = (missing: number, compacts: number, proposals: number): Policy => ({
  reminder: REMINDER, remindShare: Math.min(1, missing + compacts),
  labelTokens: estimateTokens(TAM) + estimateTokens(CHOT) * proposals, labelsOn: 'all', retryRate: 0,
});

export interface Parts { rule: number; reminder: number; labels: number; retry: number }

export interface Overhead { commands: number; totalUSD: number; ownUSD: number; share: number; medianShare: number; parts: Parts }

export function overhead(records: CommandRecord[], ruleText: string, policy: Policy): Overhead {
  const rule = estimateTokens(ruleText), line = estimateTokens(policy.reminder) * policy.remindShare, labels = policy.labelTokens;
  const carried = new Map<string, number>();
  const parts: Parts = { rule: 0, reminder: 0, labels: 0, retry: 0 };
  const shares: number[] = [];
  let total = 0, own = 0, count = 0;
  for (const r of [...records].sort((a, b) => a.start.localeCompare(b.start))) {
    const price = priceOf(r.model);
    if (!price || r.unpriced || r.usd <= 0) continue;
    const first = !carried.has(r.session);
    const old = carried.get(r.session) ?? 0;
    const writes = policy.labelsOn === 'all' || r.toolCalls > 0;
    const ruleUSD = (rule * r.n * price.read + (first ? rule * price.write1h : 0)) / 1e6;
    // Dòng nhắc: ghi đệm một lần, đọc lại ở các bước sau; phần của các lệnh trước còn nằm trong ngữ cảnh.
    const reminderUSD = (line * price.write1h + line * (r.n - 1) * price.read + old * r.n * price.read) / 1e6;
    const labelUSD = writes ? (labels * (price.output + price.write1h)) / 1e6 : 0;
    const retryUSD = writes
      ? (policy.retryRate * (r.endContext * price.read + estimateTokens(RETRY_OUTPUT) * price.output + estimateTokens('x'.repeat(RETRY_REASON)) * price.write1h)) / 1e6
      : 0;
    carried.set(r.session, old + line + (writes ? labels : 0));
    const mine = ruleUSD + reminderUSD + labelUSD + retryUSD;
    parts.rule += ruleUSD; parts.reminder += reminderUSD; parts.labels += labelUSD; parts.retry += retryUSD;
    total += r.usd; own += mine; count++;
    shares.push(mine / r.usd);
  }
  return { commands: count, totalUSD: total, ownUSD: own, share: total ? own / total : 0, medianShare: quantile(shares, 0.5), parts };
}

/** Những tỷ lệ đo được trong kho, dùng cho ước tính. */
export function measuredRates(data: Dataset) {
  const records = data.records, stats = labelStats(records);
  const share = (n: number) => (records.length ? n / records.length : 0);
  return {
    missing: stats.commands ? stats.missingDraft / stats.commands : 0,
    compacts: share(data.compactions.length),
    proposals: share(records.filter((r) => nextOf(r.labels)).length),
  };
}

/** Phần chi phí của chính công cụ (mô phỏng) với mức đo được. */
export function measuredShare(data: Dataset, ruleText: string): number {
  const m = measuredRates(data);
  return overhead(data.records, ruleText, newPolicy(m.missing, m.compacts, m.proposals)).share;
}

/** Mục nhãn trong CLAUDE.md của dự án. */
export function ruleSection(claudeMd: string): string {
  // Số mục có thể viết "14." hoặc "14\." (markdown).
  const at = claudeMd.search(/^\d+\\?\. Nhãn \[tf\]/m);
  return at < 0 ? '' : claudeMd.slice(at).split(/\r?\n(?=\d+\\?\. )/)[0]!;
}
