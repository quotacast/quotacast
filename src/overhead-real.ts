// Chi phí THẬT của chính công cụ, đo trên các phiên đã chạy (không mô phỏng số lượt).
// Đọc log trong bộ nhớ chỉ để đếm và đo độ dài; không in, không lưu nội dung.
// Còn ước lượng một chỗ: đổi độ dài chữ sang token (3 ký tự = 1 token), vì máy không có bộ đếm token.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { estimateTokens } from './overhead.ts';
import { priceOf } from './pricing.ts';
import { costUSD } from './pricing.ts';

export interface RealOverhead {
  since: string;
  sessions: number;
  commands: number;
  steps: number;
  totalUSD: number;
  reminders: number;
  labelLines: number;
  /** Số lần hook Stop chặn để xin bổ sung nhãn, và chi phí thật của các bước chạy thêm sau đó. */
  retries: number;
  parts: { rule: number; reminder: number; labels: number; retry: number };
  ownUSD: number;
  share: number;
}

/** Tên thư mục lịch sử của một dự án: mọi ký tự không phải chữ/số thành "-". */
export const projectDirName = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

interface Step { id: string; time: string; usd: number; label: number }

const textOf = (content: unknown): string[] => (typeof content === 'string' ? [content]
  : Array.isArray(content) ? content.flatMap((b) => (typeof b === 'string' ? [b] : typeof b?.text === 'string' ? [b.text] : [])) : []);

export async function measureReal(projectDir: string, since: string, ruleText: string): Promise<RealOverhead> {
  const out: RealOverhead = {
    since, sessions: 0, commands: 0, steps: 0, totalUSD: 0, reminders: 0, labelLines: 0, retries: 0,
    parts: { rule: 0, reminder: 0, labels: 0, retry: 0 }, ownUSD: 0, share: 0,
  };
  const files = (await readdir(projectDir).catch(() => [] as string[])).filter((n) => n.endsWith('.jsonl'));
  const rule = estimateTokens(ruleText);
  for (const name of files) {
    const steps = new Map<string, Step & { model: string; read: number; write1h: number; out: number }>();
    const events: { time: string; kind: 'cmd' | 'remind' | 'block'; chars?: number }[] = [];
    for (const line of (await readFile(path.join(projectDir, name), 'utf8')).split('\n')) {
      if (!line) continue;
      let r: any;
      try { r = JSON.parse(line); } catch { continue; }
      if (r.isSidechain) continue;
      const time = String(r.timestamp ?? '');
      if (r.type === 'user' && !r.isMeta && !r.toolUseResult && typeof r.message?.content === 'string'
          && ['typed', 'queued', 'sdk'].includes(r.promptSource) && !/^\/tf\b/.test(r.message.content.trim())) {
        events.push({ time, kind: 'cmd' });
      } else if (r.type === 'attachment' && r.attachment?.type === 'hook_additional_context') {
        const text = textOf(r.attachment.content).join('\n');
        if (text.includes('[tf]')) events.push({ time, kind: 'remind', chars: text.length });
      } else if (r.type === 'system' && r.subtype === 'stop_hook_summary' && r.preventedContinuation === true) {
        events.push({ time, kind: 'block' });
      } else if (r.type === 'assistant' && r.message?.usage) {
        const u = r.message.usage, model = String(r.message.model ?? '');
        const usage = {
          input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, read: u.cache_read_input_tokens ?? 0,
          write5m: u.cache_creation?.ephemeral_5m_input_tokens ?? 0,
          write1h: u.cache_creation?.ephemeral_1h_input_tokens ?? (u.cache_creation ? 0 : (u.cache_creation_input_tokens ?? 0)),
          webSearches: 0,
        };
        const usd = costUSD(model, usage, false);
        if (usd === null) continue;
        const label = textOf(r.message.content).flatMap((t) => t.split('\n')).filter((l) => l.startsWith('[tf] ')).reduce((a, l) => a + l.length, 0);
        steps.set(String(r.message.id ?? r.uuid), { id: String(r.message.id ?? r.uuid), time, usd, label, model, read: usage.read, write1h: usage.write1h, out: usage.output });
      }
    }
    const list = [...steps.values()].filter((s) => s.time >= since).sort((a, b) => a.time.localeCompare(b.time));
    if (!list.length) continue;
    const price = priceOf(list[0]!.model);
    if (!price) continue;
    out.sessions++;
    out.steps += list.length;
    out.totalUSD += list.reduce((a, s) => a + s.usd, 0);
    const after = (time: string) => list.filter((s) => s.time > time).length;
    out.parts.rule += (rule * price.write1h + rule * list.length * price.read) / 1e6;
    const mine = events.filter((e) => e.time >= since).sort((a, b) => a.time.localeCompare(b.time));
    for (const [i, e] of mine.entries()) {
      if (e.kind === 'cmd') out.commands++;
      else if (e.kind === 'remind') {
        out.reminders++;
        const t = Math.ceil((e.chars ?? 0) / 3);
        out.parts.reminder += (t * price.write1h + t * after(e.time) * price.read) / 1e6;
      } else {
        out.retries++;
        const next = mine.slice(i + 1).find((x) => x.kind === 'cmd')?.time ?? '9999';
        out.parts.retry += list.filter((s) => s.time > e.time && s.time < next).reduce((a, s) => a + s.usd, 0);
      }
    }
    for (const s of list) {
      if (!s.label) continue;
      out.labelLines++;
      const t = Math.ceil(s.label / 3);
      out.parts.labels += (t * (price.output + price.write1h) + t * after(s.time) * price.read) / 1e6;
    }
  }
  out.ownUSD = out.parts.rule + out.parts.reminder + out.parts.labels + out.parts.retry;
  out.share = out.totalUSD ? out.ownUSD / out.totalUSD : 0;
  return out;
}

const pct = (v: number) => `${(v * 100).toFixed(2).replace('.', ',')}%`;

export function realText(o: RealOverhead, lang: 'vi' | 'en'): string {
  const part = (v: number) => pct(o.totalUSD ? v / o.totalUSD : 0);
  const day = o.since.slice(0, 10);
  if (!o.commands) return lang === 'vi' ? `Chưa có lệnh nào từ ${day} trong dự án này để đo.` : `No commands since ${day} in this project to measure.`;
  return lang === 'vi'
    ? [`Chi phí công cụ thật, từ ${day}: ${pct(o.share)} chi phí dự án (mục tiêu dưới 1%).`,
       `Đo trên ${o.commands} lệnh, ${o.sessions} phiên, ${o.steps} bước (chỉ phiên chính, không tính agent con).`,
       `Gồm: quy tắc trong CLAUDE.md ${part(o.parts.rule)}, dòng nhắc ${part(o.parts.reminder)} (${o.reminders} lần), dòng nhãn ${part(o.parts.labels)} (${o.labelLines} bước), bổ sung nhãn ${part(o.parts.retry)} (${o.retries} lần chặn).`,
       'Số lượt, số bước và tiền của các bước chạy thêm là số thật; độ dài chữ đổi ra token theo 3 ký tự = 1 token (ước tính).']
      .join('\n')
    : [`Real tool cost since ${day}: ${pct(o.share)} of project cost (goal: under 1%).`,
       `Measured on ${o.commands} commands, ${o.sessions} sessions, ${o.steps} steps (main sessions only, no subagents).`,
       `Breakdown: CLAUDE.md rule ${part(o.parts.rule)}, reminder ${part(o.parts.reminder)} (${o.reminders} times), label lines ${part(o.parts.labels)} (${o.labelLines} steps), label retries ${part(o.parts.retry)} (${o.retries} blocks).`,
       'Counts, steps and the cost of extra steps are real; text length is converted at 3 characters per token (estimate).']
      .join('\n');
}
