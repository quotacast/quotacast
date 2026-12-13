// Số liệu không nội dung (lớp 3). Đợt này CHỈ dựng và cho xem trước: không có mã nào gửi lên mạng.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from './config.ts';
import { matchMarks, readMarks } from './experiment.ts';
import { isPlanUser } from './limits.ts';
import { measuredShare, ruleSection } from './overhead.ts';
import { FORMAT, outgoing } from './privacy.ts';
import { NO_INTENT } from './records.ts';
import { loadDataset, readJson, writeJson, type Dataset } from './store.ts';

/** Mã máy và bảng giải mã khu vực. File này chỉ nằm trên máy. */
export interface Ids { machine: string; areas: Record<string, string> }

const idsFile = (store: string) => path.join(store, 'telemetry.json');
const code = (prefix: string, bytes: number) => `${prefix}-${randomBytes(bytes).toString('hex')}`;
const emptyAreas = (): Record<string, string> => Object.create(null) as Record<string, string>;
const fresh = (): Ids => ({ machine: code('m', 8), areas: emptyAreas() });

export async function readIds(store: string): Promise<Ids> {
  const saved = await readJson<Ids | null>(idsFile(store), null);
  if (!saved?.machine) return fresh();
  const areas = emptyAreas();
  if (saved.areas && typeof saved.areas === 'object') {
    for (const [k, v] of Object.entries(saved.areas)) if (typeof v === 'string') areas[k] = v;
  }
  return { machine: saved.machine, areas };
}

/** Đổi mã máy và mọi mã khu vực, để dữ liệu mới không nối được với dữ liệu cũ. */
export async function resetIds(store: string): Promise<Ids> {
  const ids = fresh();
  await writeJson(idsFile(store), ids);
  return ids;
}

/** `limit` lệnh gần nhất, đúng như sẽ được gửi. */
export function buildPayload(data: Dataset, ids: Ids, matched: ReturnType<typeof matchMarks>, ownCostShare: number, limit: number, now: Date) {
  const forecasts = new Map(matched.map((m) => [m.record.id, m.mark.forecast]));
  const areaCode = (project: string, area: string) => {
    const k = `${project}\n${area}`;
    return Object.hasOwn(ids.areas, k) ? ids.areas[k]! : (ids.areas[k] = code('k', 4));
  };
  const records = data.records.slice(-limit).map((r) => {
    const f = forecasts.get(r.id), facts = r.facts;
    return {
      model: r.steps[0]?.model ?? r.model, effort: r.effort, lang: r.lang, intent: r.intent ?? NO_INTENT, interaction: r.interaction,
      c0: r.c0, ...r.env, images: r.images, ...(typeof r.idleMs === 'number' && { idleSec: r.idleMs / 1000 }),
      quotaPct: r.quota?.before, prevN: r.prevN ?? undefined, prevUsd: r.prevUsd ?? undefined,
      steps: r.steps.map((s) => ({ input: s.usage.input, output: s.usage.output, read: s.usage.read, write: s.usage.write5m + s.usage.write1h, calls: s.calls })),
      n: r.n, delta: r.delta === null ? undefined : Math.max(0, r.delta),
      ...facts, durationSec: facts && facts.durationMs / 1000,
      usd: r.usd, forecastLoUsd: f?.lo?.usd, forecastHiUsd: f?.hi?.usd,
      areas: (facts?.areas ?? []).map((a) => areaCode(r.project, a)),
    };
  });
  return outgoing({ format: FORMAT, machine: ids.machine, plan: isPlanUser(data.samples, now) ? 'goi' : 'khong-ro', ownCostShare, records });
}

export async function showText(store: string, config: Config, limit: number, now = new Date()): Promise<string> {
  const vi = config.ngon_ngu === 'vi';
  if (!config.telemetry) {
    return vi ? 'Telemetry đang tắt: sẽ không gửi gì. Bật lại: /tf config telemetry=on'
      : 'Telemetry is off: nothing would be sent. To turn it on: /tf config telemetry=on';
  }
  const data = await loadDataset(store), ids = await readIds(store);
  const rule = ruleSection(await readFile('CLAUDE.md', 'utf8').catch(() => ''));
  const payload = buildPayload(data, ids, matchMarks(await readMarks(store), data.records), measuredShare(data, rule), limit, now);
  await writeJson(idsFile(store), ids);
  const head = vi
    ? `Xem trước (${limit} lệnh gần nhất). Hiện CHƯA gửi gì lên mạng. Tắt: /tf config telemetry=off · đổi mã máy: /tf telemetry reset-id`
    : `Preview (last ${limit} commands). Nothing is sent over the network yet. Off: /tf config telemetry=off · new machine id: /tf telemetry reset-id`;
  return `${head}\n${JSON.stringify(payload)}`;
}
