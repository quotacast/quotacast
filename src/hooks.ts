// Hook của Claude Code (cài trong .claude/settings.json của dự án).
// Quy tắc riêng tư: không lưu, không in nội dung lệnh hay câu trả lời; chỉ giữ nhãn mã, con số, mã băm.
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { batteryDue, bigCommand, isBloated, promptHash, spentSince } from './alerts.ts';
import { isBenchEnv, isBenchName } from './bench.ts';
import { readConfig, type Config } from './config.ts';
import { controlLine, runControl } from './control.ts';
import { compactOutlook, forecast, startOf, type Before, type CompactOutlook, type Forecast } from './forecast.ts';
import { defaultProjectsDir, safeTranscript } from './history.ts';
import { bloatLabel, draftLabel, nextOf, normalizeLabels, parseLabels, TOPICS, TYPES, type WorkType } from './labels.ts';
import { current, isPlanUser, readSamples } from './limits.ts';
import { percentText, text, toneOf, usdText, type View } from './messages.ts';
import { toPercent } from './percent.ts';
import type { CommandRecord, Digest } from './records.ts';
import { languageOf } from './signals.ts';
import { combine, learnable, readDigests, readJson, refreshSession, writeJson, type Dataset } from './store.ts';
import { queryNow, type Known } from './variables.ts';

export interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  transcript_path?: string;
  prompt?: string;
  last_assistant_message?: string;
  stop_hook_active?: boolean;
}

export interface HookOutput {
  decision?: 'block';
  reason?: string;
  systemMessage?: string;
  hookSpecificOutput?: { hookEventName: string; additionalContext?: string; suppressOriginalPrompt?: boolean };
}

export interface Context { store: string; now: Date; projectsDir?: string }

/** Một mốc dự báo: token sau mốc này được cộng cho dự báo này tới mốc kế tiếp. */
export interface Mark {
  time: string;
  session: string;
  /** % hạn mức 5 giờ đã dùng lúc đặt mốc. */
  used?: number;
  forecast: Forecast | null;
  lo?: number;
  hi?: number;
  /** Mốc ghi trong phiên bài test (bench); mặc định bị loại khi chấm dự báo thật. */
  bench?: boolean;
}

export interface SessionState {
  transcript?: string;
  mark?: Mark;
  /** Lệnh đã bị yêu cầu bổ sung nhãn: không hỏi lần hai. */
  askedFor?: string;
  /** Lần compact đã nhắc lại nhãn. */
  compactTold?: string;
  /** Đã báo "sắp tự compact" cho đoạn bắt đầu sau lần compact này ("dau" nếu chưa compact lần nào). */
  soonTold?: string;
  /** Mốc đã báo phình (theo số đo) và mốc đã chuyển lời agent báo phình. */
  bloatTold?: string;
  saidTold?: string;
  /** Lệnh của mốc đã trả lời xong. */
  done?: boolean;
  /** Lệnh vừa bị chặn để hỏi: chỉ giữ mã băm. */
  blocked?: { hash: string; time: string };
}

const safe = (name: string) => name.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 100);
export const stateFile = (store: string, session: string) => path.join(store, 'trang-thai', `${safe(session)}.json`);
export const readState = (store: string, session: string) => readJson<SessionState>(stateFile(store, session), {});

/** Tin máy tự gửi và lệnh có sẵn chạy trên máy: không phải lời giao việc, không đặt mốc. */
export const isMachinePrompt = (prompt: string) =>
  /^\s*(?:<(?:task-notification|agent-message|cross-session|system-reminder)\b|\/(?:usage|clear|cost|status|context|config|help|model|effort|exit|compact)\b)/.test(prompt);

interface Loaded { data: Dataset; own: Digest[]; config: Config; view: View }

/** Đọc lại phiên đang chạy rồi gộp với bản tóm tắt các phiên khác. */
export async function load(ctx: Context, transcript: string | undefined): Promise<Loaded> {
  const safePath = safeTranscript(transcript, ctx.projectsDir ?? defaultProjectsDir());
  let own: Digest[] = [];
  if (safePath) {
    try { own = await refreshSession(safePath, ctx.store); } catch { /* phiên mới chưa có file */ }
  }
  const [saved, samples, config] = await Promise.all([readDigests(ctx.store), readSamples(ctx.store), readConfig(ctx.store)]);
  const ids = new Set(own.map((d) => d.session));
  const data = combine([...saved.filter((d) => !ids.has(d.session)), ...own], samples);
  return { data, own, config, view: viewOf(config, data, ctx.now) };
}

export const viewOf = (config: Config, data: Dataset, now: Date): View =>
  ({ lang: config.ngon_ngu, plan: isPlanUser(data.samples, now), conversion: data.conversion, minGroup: config.nhom_toi_thieu });

const leftOf = (loaded: Loaded, now: Date) => {
  const w = current(loaded.data.samples, 'fiveHour', now);
  return w && Math.max(0, 100 - w.used);
};
const toneNow = (loaded: Loaded, left: number | undefined) => toneOf(loaded.config.muc_pin, left ?? 100);

const beforeOf = (r: CommandRecord): Before => ({ endContext: r.endContext, lastStep: r.lastStep, model: r.model, ttlMs: r.ttlMs });

export const latestOf = (data: Dataset, session: string) => data.records.filter((r) => r.session === session).pop();

export function forecastFor(loaded: Pick<Loaded, 'data' | 'config'>, session: string, now: string, type?: WorkType, extra: Pick<Known, 'lang'> = {}): Forecast | null {
  const { data, config } = loaded;
  const past = data.records.filter(learnable);
  const own = data.records.filter((r) => r.session === session);
  const last = own[own.length - 1];
  const start = startOf(past, session, data.compactions, now, last && beforeOf(last));
  if (!start) return null;
  const quota = current(data.samples, 'fiveHour', new Date(now))?.used;
  return forecast(past, start, type, config.nhom_toi_thieu, queryNow(own, now, { ...extra, ...(quota !== undefined && { quota }) }));
}

/** Phiên này có sắp tự compact không (chỉ dựa vào ngữ cảnh sau bước cuối). */
export function outlookFor(data: Dataset, session: string, now: string): (CompactOutlook & { mark: string }) | null {
  const last = latestOf(data, session);
  if (!last) return null;
  const mark = data.compactions.filter((c) => c.sessionId === session).map((c) => c.time).sort().pop() ?? 'dau';
  // Vừa compact xong mà chưa có bước nào: ngữ cảnh cũ không còn đúng.
  if (mark > last.lastStep) return null;
  const outlook = compactOutlook(data.records.filter(learnable), data.compactions, session, last.endContext, now);
  return outlook && { ...outlook, mark };
}

// Dòng này nằm lại trong ngữ cảnh của mọi bước sau nên phải thật ngắn; quy tắc đầy đủ ở CLAUDE.md.
export const REMINDER = '[tf] tam (CLAUDE.md)';

/** Lần compact mới nhất của phiên, nếu chưa nhắc lại. */
function newCompaction(data: Dataset, session: string, told: string | undefined): string | undefined {
  const last = data.compactions.filter((c) => c.sessionId === session).map((c) => c.time).sort().pop();
  return last && last !== told ? last : undefined;
}
const remind = (event: string): HookOutput => ({ hookSpecificOutput: { hookEventName: event, additionalContext: REMINDER } });

async function onPrompt(input: HookInput, ctx: Context): Promise<HookOutput | null> {
  const prompt = input.prompt ?? '', session = input.session_id ?? '';
  // "/tf ...": xử lý ngay trên máy rồi chặn, không gửi tới mô hình nên không tốn hạn mức.
  const words = controlLine(prompt);
  if (words) {
    const result = await runControl(words, ctx.store, ctx.now);
    return {
      decision: 'block', reason: `[token-forecast] ${result.text}`,
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', suppressOriginalPrompt: true },
    };
  }
  if (!session || isMachinePrompt(prompt)) return null;
  const loaded = await load(ctx, input.transcript_path);
  const now = ctx.now.toISOString();
  const lang = languageOf(prompt);
  const f = forecastFor(loaded, session, now, undefined, { ...(lang && { lang }) });
  const state = await readState(ctx.store, session);
  const used = current(loaded.data.samples, 'fiveHour', ctx.now)?.used;
  const pct = (e: Forecast['lo']) => (e ? toPercent(loaded.data.conversion, e.usd, e.mix) ?? undefined : undefined);
  const lo = pct(f?.lo), hi = pct(f?.hi);
  const messages = await battery(loaded, ctx);
  const soon = outlookFor(loaded.data, session, now);
  if (soon && state.soonTold !== soon.mark) { messages.push(text.compactSoon(loaded.view.lang, soon)); state.soonTold = soon.mark; }
  const { blocked, ...rest } = state;
  const hash = promptHash(session, prompt);
  // Gửi lại đúng lệnh vừa bị chặn nghĩa là đồng ý chạy.
  const agreed = blocked?.hash === hash && ctx.now.getTime() - Date.parse(blocked.time) <= loaded.config.gui_lai_trong_phut * 60_000;
  const big = f && bigCommand(loaded.config, hi, used);
  // Chỉ chặn khi cận trên vượt quá phần còn lại. Lệnh lớn dưới mức đó chỉ báo trên thanh trạng thái.
  if (f && big?.over && !agreed) {
    const tone = toneNow(loaded, big.left);
    if (!loaded.config.dung_hoi_toi) {
      await writeJson(stateFile(ctx.store, session), { ...rest, blocked: { hash, time: now } });
      return { decision: 'block', reason: [...messages, text.block(loaded.view, f, big.left, tone)].join('\n') };
    }
    messages.push(text.overNoAsk(loaded.view, f, big.left, tone));
  }
  // Chỉ nhắc khi lệnh trước thiếu dòng tạm, và luôn nhắc sau mỗi lần compact.
  const compacted = newCompaction(loaded.data, session, state.compactTold);
  const previous = latestOf(loaded.data, session);
  const due = loaded.config.nhac_nhan && (loaded.config.nhac_moi_lenh || !!compacted || (!!previous && !draftLabel(previous.labels)));
  const safePath = safeTranscript(input.transcript_path, ctx.projectsDir ?? defaultProjectsDir());
  const isBench = isBenchEnv() || isBenchName(session) || (!!safePath && isBenchName(path.basename(path.dirname(safePath))));
  const mark: Mark = {
    time: now, session, forecast: f,
    ...(used !== undefined && { used }), ...(lo !== undefined && { lo }), ...(hi !== undefined && { hi }),
    ...(isBench && { bench: true }),
  };
  const { done: _done, ...kept } = rest;
  await writeJson(stateFile(ctx.store, session), { ...kept, ...(safePath && { transcript: safePath }), ...(compacted && { compactTold: compacted }), mark });
  await mkdir(ctx.store, { recursive: true });
  await appendFile(path.join(ctx.store, 'moc.jsonl'), `${JSON.stringify(mark)}\n`, 'utf8');
  return output(messages, due ? remind('UserPromptSubmit') : {});
}

const output = (messages: string[], rest: HookOutput = {}): HookOutput | null => {
  const out = { ...rest, ...(messages.length && { systemMessage: messages.join('\n') }) };
  return Object.keys(out).length ? out : null;
};

async function battery(loaded: Loaded, ctx: Context): Promise<string[]> {
  const window = current(loaded.data.samples, 'fiveHour', ctx.now);
  const left = await batteryDue(ctx.store, loaded.config, window);
  if (left === null) return [];
  return [text.battery(loaded.view.lang, left, new Date(window!.resetsAt * 1000).toLocaleString('sv-SE').slice(11, 16), toneNow(loaded, left))];
}

/** Việc phình ra: theo số đo, hoặc theo lời agent ghi. Mỗi thứ báo một lần mỗi mốc. */
function bloat(loaded: Loaded, now: Date, state: SessionState, record: CommandRecord | undefined): { messages: string[]; state: SessionState } {
  const mark = state.mark;
  if (!mark) return { messages: [], state };
  const messages: string[] = [], next = { ...state };
  const left = loaded.view.plan ? leftOf(loaded, now) : undefined, tone = toneNow(loaded, left);
  const said = record && record.start >= new Date(Date.parse(mark.time) - 60_000).toISOString() ? bloatLabel(record.labels)?.reason : undefined;
  const spent = spentSince(loaded.data.turns, mark.session, mark.time);
  if (state.bloatTold !== mark.time && isBloated(loaded.config, loaded.data.conversion, mark.forecast, spent)) {
    const upper = mark.forecast!.hi!;
    const show = (usd: number, mix: typeof spent.mix) => {
      const p = loaded.view.plan ? toPercent(loaded.data.conversion, usd, mix) : null;
      return p === null ? usdText(loaded.view.lang, usd) : percentText(loaded.view.lang, p);
    };
    messages.push(text.bloat(loaded.view.lang, show(spent.usd, spent.mix), show(upper.usd, upper.mix), left, tone, said));
    next.bloatTold = next.saidTold = mark.time;
  } else if (said && state.saidTold !== mark.time) {
    messages.push(text.bloatSaid(loaded.view.lang, said, left, tone));
    next.saidTold = mark.time;
  }
  return { messages, state: next };
}

/** Sau mỗi đợt dùng công cụ: báo pin yếu và việc phình. */
async function onToolBatch(input: HookInput, ctx: Context): Promise<HookOutput | null> {
  const session = input.session_id ?? '';
  if (!session) return null;
  const loaded = await load(ctx, input.transcript_path);
  const checked = bloat(loaded, ctx.now, await readState(ctx.store, session), latestOf(loaded.data, session));
  const messages = [...await battery(loaded, ctx), ...checked.messages];
  // Compact giữa chừng một lệnh: nhắc ngay ở đợt công cụ kế tiếp.
  const compacted = loaded.config.nhac_nhan ? newCompaction(loaded.data, session, checked.state.compactTold) : undefined;
  if (checked.messages.length || compacted) {
    await writeJson(stateFile(ctx.store, session), { ...checked.state, ...(compacted && { compactTold: compacted }) });
  }
  return output(messages, compacted ? remind('PostToolBatch') : {});
}

async function onStop(input: HookInput, ctx: Context): Promise<HookOutput | null> {
  const session = input.session_id ?? '';
  if (!session) return null;
  const loaded = await load(ctx, input.transcript_path);
  const record = latestOf(loaded.data, session);
  if (!record) return null;
  // File lịch sử có thể chưa kịp ghi câu trả lời cuối: đọc thêm nhãn từ chính câu đó.
  const extra = normalizeLabels(parseLabels(input.last_assistant_message ?? '', ctx.now.toISOString()))
    .filter((l) => !record.labels.some((x) => x.kind === l.kind));
  const labels = [...record.labels, ...extra];
  const checked = bloat(loaded, ctx.now, await readState(ctx.store, session), record);
  const messages = [...await battery(loaded, ctx), ...checked.messages];
  const state = checked.state;
  if (!draftLabel(labels) && loaded.config.nhac_nhan && loaded.config.bo_sung_nhan && !input.stop_hook_active && state.askedFor !== record.id) {
    await writeJson(stateFile(ctx.store, session), { ...state, askedFor: record.id });
    return output(messages, { decision: 'block', reason: `[tf] Missing intent label. Reply with only this one line, filled in: [tf] tam: type=<${TYPES.join('|')}> topic=<${TOPICS.join('|')}>` });
  }
  await writeJson(stateFile(ctx.store, session), { ...state, done: true });
  const next = nextOf(labels);
  if (next) {
    const f = forecastFor(loaded, session, ctx.now.toISOString(), next);
    const left = leftOf(loaded, ctx.now);
    if (f) messages.push(text.quote(loaded.view, next, f, left, toneNow(loaded, left)));
  }
  return output(messages);
}

export async function handleHook(input: HookInput, ctx: Context): Promise<HookOutput | null> {
  if (input.hook_event_name === 'UserPromptSubmit') return onPrompt(input, ctx);
  if (input.hook_event_name === 'Stop') return onStop(input, ctx);
  if (input.hook_event_name === 'PostToolBatch') return onToolBatch(input, ctx);
  return null;
}
