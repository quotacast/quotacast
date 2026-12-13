// Đo việc gắn nhãn: thiếu dòng tạm bao nhiêu, phân bố ý định và kiểu tương tác (chỉ theo lời agent ghi).
import { quantile } from './backtest.ts';
import { table } from './format.ts';
import { draftLabel, INTERACTIONS, type Interaction } from './labels.ts';
import { typeOf, type CommandRecord } from './records.ts';
import { INTENTS } from './privacy.ts';

export interface LabelStats {
  /** Các số "thiếu nhãn" tính từ lệnh đầu tiên có nhãn (hoặc từ `since`): trước đó chưa có quy tắc. */
  since: string;
  commands: number;
  missingDraft: number;
  /** Trong đó: lệnh có dùng công cụ. */
  needed: number;
  neededMissing: number;
  /** Lệnh lớn: một phần tư tốn nhất. */
  big: number;
  bigMissing: number;
  missingCostShare: number;
  agents: number;
  agentsLabelled: number;
  /** Trên MỌI lệnh trong kho. */
  all: number;
  intents: Record<(typeof INTENTS)[number], number>;
  interactions: Record<Interaction | 'chua-ghi', number>;
}

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

export function labelStats(records: CommandRecord[], since?: string): LabelStats {
  const from = since ?? records.filter((r) => r.labels.length).map((r) => r.start).sort()[0] ?? '';
  const list = from ? records.filter((r) => r.start >= from) : [];
  const lacks = (r: CommandRecord) => !draftLabel(r.labels);
  const missing = list.filter(lacks);
  const needed = list.filter((r) => r.toolCalls > 0);
  const cut = quantile(list.map((r) => r.usd), 0.75);
  const big = list.filter((r) => r.usd >= cut);
  const total = list.reduce((a, r) => a + r.usd, 0);
  const agents = list.flatMap((r) => r.agents);
  const intents = zero(INTENTS), interactions = zero([...INTERACTIONS, 'chua-ghi'] as const);
  for (const r of records) {
    intents[typeOf(r) ?? 'chua-ro-y-dinh']++;
    interactions[draftLabel(r.labels)?.interaction ?? 'chua-ghi']++;
  }
  return {
    since: from, commands: list.length, missingDraft: missing.length,
    needed: needed.length, neededMissing: needed.filter(lacks).length,
    big: big.length, bigMissing: big.filter(lacks).length,
    missingCostShare: total ? missing.reduce((a, r) => a + r.usd, 0) / total : 0,
    agents: agents.length, agentsLabelled: agents.filter((a) => a.labels.some((l) => l.type)).length,
    all: records.length, intents, interactions,
  };
}

export function labelText(s: LabelStats, lang: 'vi' | 'en' = 'vi'): string {
  const t = (v: string, e: string) => (lang === 'vi' ? v : e);
  const share = (a: number, b: number) => (b ? `${a}/${b} (${Math.round((a / b) * 100)}%)` : t('chưa có lệnh nào', 'no commands yet'));
  const spread = (counts: Record<string, number>) => Object.entries(counts).map(([k, v]) => `  ${k}: ${share(v, s.all)}`);
  if (!s.all && !s.commands) return t('Chưa có lệnh nào trong kho.', 'No commands stored yet.');
  const since = s.since ? new Date(s.since).toLocaleString('sv-SE').slice(0, 16) : '–';
  return [
    t(`Tính từ ${since}: ${s.commands} lệnh.`, `Since ${since}: ${s.commands} commands.`),
    table([t('Số đo', 'Measure'), t('Kết quả', 'Result')], [
      [t('Thiếu nhãn tạm (mọi lệnh)', 'Missing intent label (all)'), share(s.missingDraft, s.commands)],
      [t('Thiếu nhãn tạm (lệnh có dùng công cụ)', 'Missing intent label (with tools)'), share(s.neededMissing, s.needed)],
      [t('Lệnh lớn (1/4 tốn nhất) thiếu nhãn tạm', 'Big commands (top 1/4) missing'), share(s.bigMissing, s.big)],
      [t('Phần chi phí nằm ở lệnh thiếu nhãn', 'Cost share in unlabelled commands'), s.commands ? `${Math.round(s.missingCostShare * 100)}%` : '–'],
      [t('Agent con có nhãn', 'Subagents with a label'), share(s.agentsLabelled, s.agents)],
    ], 2),
    t(`Phân bố trên ${s.all} lệnh trong kho. Ý định (theo dòng tam):`, `Over ${s.all} stored commands. Intents (from the tam line):`),
    ...spread(s.intents),
    t('Kiểu tương tác (theo kieu= ở dòng tam):', 'Interaction types (kieu= on the tam line):'),
    ...spread(s.interactions),
  ].join('\n');
}
