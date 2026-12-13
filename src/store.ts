// Kho của token-forecast trên máy (mặc định ~/.token-forecast). Chỉ chứa mã và con số.
// Lịch sử của Claude Code chỉ được đọc.
import { isBenchRecord } from './bench.ts';
import { readConfig } from './config.ts';
import { normalizeLabels, type Label } from './labels.ts';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { readHistory } from './history.ts';
import { readSamples, type Sample } from './limits.ts';
import { commandQuotas, intervals, learnConversion, type CommandQuota, type Conversion, type Interval } from './percent.ts';
import { digests, type CommandRecord, type Digest } from './records.ts';
import type { CacheMiss, Compaction, Reconcile, Report, TimelineTurn } from './types.ts';

const sessionDir = (store: string) => path.join(store, 'phien');
const safe = (name: string) => name.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 100);

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return fallback; }
}

/** Ghi qua file tạm rồi đổi tên, để lệnh chạy song song không đọc phải file ghi dở. */
export async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temp, JSON.stringify(value), 'utf8');
  try { await rename(temp, file); } catch (error) { await rm(temp, { force: true }); throw error; }
}

const noNote = (labels: Label[]) => labels.map(({ note: _note, ...rest }) => rest);

/** Bỏ mọi chữ tự do (tên phiên, recap, mô tả agent ghi); giữ số, mã và con trỏ. */
export function withoutText({ notes, ...d }: Digest): Digest {
  return {
    ...d,
    ...(notes && { notes: { recaps: [], summaries: notes.summaries } }),
    records: d.records.map(({ description: _description, ...r }) => ({ ...r, labels: noNote(r.labels), agents: r.agents.map((a) => ({ ...a, labels: noNote(a.labels) })) })),
  };
}

async function save(store: string, list: Digest[]) {
  const keep = (await readConfig(store)).luu_chu;
  for (const d of list) await writeJson(path.join(sessionDir(store), `${safe(d.session)}.json`), keep ? d : withoutText(d));
}

/** Ghi lại mọi bản tóm tắt đã lưu mà không còn chữ tự do (khi người dùng tắt save-text). */
export async function scrubStore(store: string) {
  await save(store, await readDigests(store));
}

/** Ghi bản tóm tắt mọi phiên từ một báo cáo lịch sử bất kỳ (Claude Code hoặc Antigravity). */
export async function learnReport(report: Report, store: string): Promise<Digest[]> {
  const list = digests(report);
  await save(store, list);
  return list;
}

/** Đọc toàn bộ lịch sử và ghi lại bản tóm tắt mọi phiên. */
export async function learnAll(projectsDir: string, store: string): Promise<Digest[]> {
  return learnReport(await readHistory(projectsDir), store);
}

/** Chỉ đọc lại một phiên (file .jsonl của nó) và cập nhật bản tóm tắt. */
export async function refreshSession(transcript: string, store: string): Promise<Digest[]> {
  const projectsDir = path.dirname(path.dirname(transcript));
  const list = digests(await readHistory(projectsDir, { sessionFiles: [transcript] }));
  await save(store, list);
  return list;
}

export async function readDigests(store: string): Promise<Digest[]> {
  let names: string[];
  try { names = await readdir(sessionDir(store)); } catch { return []; }
  const list = await Promise.all(names.filter((n) => n.endsWith('.json'))
    .map((n) => readJson<Digest | null>(path.join(sessionDir(store), n), null)));
  return list.filter((d): d is Digest => Array.isArray(d?.records));
}

export interface Dataset {
  records: (CommandRecord & { quota?: CommandQuota })[];
  turns: TimelineTurn[];
  compactions: Compaction[];
  cacheMisses: CacheMiss[];
  reconciles: Reconcile[];
  samples: Sample[];
  intervals: Interval[];
  conversion: Conversion;
}

/** Gộp các phiên (khử trùng phần bị chép sang phiên khác) và gắn % hạn mức. */
export function combine(list: Digest[], samples: Sample[]): Dataset {
  const seen = new Set<string>(), keys = new Set<string>();
  const records: Dataset['records'] = [];
  const turns: TimelineTurn[] = [];
  for (const d of [...list].sort((a, b) => (a.records[0]?.start ?? '').localeCompare(b.records[0]?.start ?? ''))) {
    for (const r of d.records) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      records.push({ ...r, labels: normalizeLabels(r.labels), agents: r.agents.map((a) => ({ ...a, labels: normalizeLabels(a.labels) })) });
    }
    for (const t of d.turns) if (!keys.has(t.key)) { keys.add(t.key); turns.push(t); }
  }
  records.sort((a, b) => a.start.localeCompare(b.start));
  turns.sort((a, b) => a.time.localeCompare(b.time));
  const quotas = commandQuotas(samples, turns, records);
  for (const r of records) { const q = quotas.get(r.id); if (q) r.quota = q; }
  const spans = intervals(samples, turns, new Set(records.filter((r) => r.interrupted).map((r) => r.id)));
  return {
    records, turns, samples, intervals: spans, conversion: learnConversion(spans),
    compactions: list.flatMap((d) => d.compactions),
    cacheMisses: list.flatMap((d) => d.cacheMisses),
    reconciles: list.flatMap((d) => (d.reconcile ? [d.reconcile] : [])),
  };
}

export async function loadDataset(store: string): Promise<Dataset> {
  return combine(await readDigests(store), await readSamples(store));
}

/** Lệnh dùng được để học: không bị ngắt, không lẫn phần dùng ở ngoài, tính được giá, không phải bài test (bench). */
export const learnable = (r: Dataset['records'][number]) => !r.interrupted && !r.quota?.mixed && !r.unpriced && !isBenchRecord(r);
