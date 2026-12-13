// SỰ THẬT đo được của một lệnh, lấy từ log sau khi lệnh xong. Không gọi mô hình, không tốn token.
// Công cụ KHÔNG suy ý định hay kiểu tương tác bằng quy tắc (quyết định đợt 2): những thứ đó chỉ lấy từ dòng tam của agent.
// (Tên file giữ từ đợt 1; nội dung nhãn tự đoán đã bỏ.)
import type { ToolUse } from './actions.ts';
import { roundSize } from './actions.ts';
import type { Topic } from './labels.ts';
import type { Step } from './types.ts';

export interface Facts {
  filesRead: number;
  /** Tính cả file ghi bằng lệnh shell. */
  filesEdited: number;
  filesCreated: number;
  /** Số ký tự đọc và ghi, làm tròn. */
  readSize: number;
  editSize: number;
  shellRuns: number;
  /** Số lần dùng công cụ bị lỗi. */
  errors: number;
  webCalls: number;
  subagents: number;
  /** Số công cụ gọi cùng lúc: nhiều nhất, và trung bình trên các bước có gọi công cụ. */
  parallelMax: number;
  parallelMean: number;
  cacheMisses: number;
  compacts: number;
  durationMs: number;
  /** Khu vực của các file bị sửa. */
  areas: Topic[];
}

// File nháp và ghi nhớ của Claude không tính là sửa dự án.
const SIDE_FILE = /(^|\/)(scratchpad|tmp)\/|\/AppData\/Local\/Temp\/|\/\.claude\/projects\//i;
const unique = (list: string[]) => [...new Set(list)];

export const editedFiles = (tools: ToolUse[]) => unique(tools.filter((t) => t.ok !== false)
  .flatMap((t) => [...(t.kind === 'edit' && t.file ? [t.file] : []), ...(t.writes ?? [])])
  .map((f) => f.replace(/\\/g, '/').replace(/^\.\//, ''))
  .filter((f) => !SIDE_FILE.test(f)));

export const wroteScript = (tools: ToolUse[]) => tools.some((t) => t.script && t.ok !== false);

const AREAS: [Topic, RegExp][] = [
  ['bench', /(^|\/)(docs\/(bench-log|accuracy-log)\.md|scripts\/[^/]*(bench|kiem-tra)[^/]*)$/],
  ['docs', /\.md$/i],
  ['forecast', /(^|\/)(src|test)\/(forecast|percent|quota|pricing|backtest|variables|experiment)[^/]*$/],
  ['display', /(^|\/)(src|test)\/(statusline|messages|format|display|[^/]*-format)[^/]*$/],
  ['hooks', /(^|\/)((src|test)\/(hooks|alerts|control|config)[^/]*|\.claude\/settings[^/]*\.json)$/],
  ['measure', /(^|\/)(src|test)\/(history|records|labels|label-stats|signals|store|types|actions|auto-label|privacy|telemetry|limits|overhead|measure)[^/]*$/],
];
export const areaOf = (file: string): Topic | undefined => AREAS.find(([, rule]) => rule.test(file))?.[0];

export interface Measured {
  tools: ToolUse[];
  /** Bước của agent chính và agent con. */
  steps: Step[];
  subagents: number;
  webSearches: number;
  cacheMisses: number;
  compacts: number;
  durationMs: number;
}

export function factsOf(m: Measured): Facts {
  const edited = editedFiles(m.tools);
  const sum = (list: ToolUse[]) => roundSize(list.reduce((a, t) => a + (t.size ?? 0), 0));
  const calls = m.steps.map((s) => s.calls ?? 0).filter((n) => n > 0);
  return {
    filesRead: unique(m.tools.filter((t) => t.kind === 'read' && t.file).map((t) => t.file!)).length,
    filesEdited: edited.length,
    filesCreated: unique(m.tools.filter((t) => t.created && t.file && edited.includes(t.file)).map((t) => t.file!)).length,
    readSize: sum(m.tools.filter((t) => t.kind === 'read')),
    editSize: sum(m.tools.filter((t) => t.kind === 'edit' || t.writes)),
    shellRuns: m.tools.filter((t) => t.cmds).length,
    errors: m.tools.filter((t) => t.ok === false).length,
    webCalls: m.webSearches + m.tools.filter((t) => t.name === 'WebFetch').length,
    subagents: m.subagents,
    parallelMax: Math.max(0, ...calls),
    parallelMean: calls.length ? Math.round((calls.reduce((a, n) => a + n, 0) / calls.length) * 10) / 10 : 0,
    cacheMisses: m.cacheMisses,
    compacts: m.compacts,
    durationMs: m.durationMs,
    areas: unique(edited.flatMap((f) => areaOf(f) ?? [])) as Topic[],
  };
}
