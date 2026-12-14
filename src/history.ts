// Đọc lịch sử Claude Code. CHỈ ĐỌC.
// Quy tắc riêng tư: chỉ trích mã, mốc thời gian và con số. Không giữ, không in nội dung câu lệnh hay code.
// Lời giao việc được đọc trong bộ nhớ để tính thành con số (xem signals.ts).
import { createReadStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { readToolResult, readToolUse, type ToolUse } from './actions.ts';
import { parseLabels, type Label } from './labels.ts';
import { costUSD } from './pricing.ts';
import { readSignals } from './signals.ts';
import type { Agent, CacheMiss, Command, Compaction, Project, Reconcile, Report, SessionNotes, Step, ToolEnv, Totals, Usage } from './types.ts';

/** Lệch quá tỷ lệ này so với số Claude Code tự ghi thì phiên bị gắn cờ "thiếu dữ liệu". */
export const MISSING_GAP = 0.05;

export function defaultProjectsDir(): string {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), 'projects');
}

/** Chỉ chấp nhận file .jsonl nằm bên trong thư mục projects của Claude Code. */
export function safeTranscript(transcript: string | undefined, projectsDir = defaultProjectsDir()): string | undefined {
  if (!transcript || transcript.includes('\0') || !transcript.endsWith('.jsonl')) return undefined;
  const root = path.resolve(projectsDir);
  const target = path.resolve(transcript);
  const normRoot = process.platform === 'win32' ? root.toLowerCase() : root;
  const normTarget = process.platform === 'win32' ? target.toLowerCase() : target;
  const rel = path.relative(normRoot, normTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return undefined;
  return target;
}

export function emptyTotals(): Totals {
  return {
    input: 0, output: 0, write5m: 0, write1h: 0, read: 0, webSearches: 0,
    turns: 0, subagentTurns: 0, toolCalls: 0, usd: 0, unpricedTurns: 0,
  };
}

interface Turn {
  model: string;
  usage: Usage;
  fast: boolean;
  time: string;
  sidechain: boolean;
  tools: Set<string>;
  project: ProjectDraft;
  command: Command | undefined;
  key: string;
  sessionId: string;
  agent: AgentDraft | undefined;
  labels: Map<string, Label>;
  effort: string;
}

interface AgentDraft { id: string; agentType: string }

/** Một dòng cost-state: tổng Claude Code tự ghi tới thời điểm đó. */
interface CostState { sessionId: string; usd: number; from: number; until: string; keys: Set<string> }

interface ProjectDraft {
  key: string;
  cwd: string;
  sessions: Set<string>;
  commands: Command[];
}

const NOTE_MAX = 300;
// Chuỗi dài liền nhau kiểu khóa bí mật bị che trước khi lưu.
const clip = (v: string) => v.replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}/g, '***').slice(0, NOTE_MAX);

/** Chỉ tách ở "\n": readline của Node còn tách ở U+2028/U+2029 nằm trong nội dung. */
export async function* lines(file: string): AsyncGenerator<string> {
  let parts: string[] = [];
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) {
    const pieces = (chunk as string).split('\n');
    if (pieces.length === 1) { parts.push(pieces[0]!); continue; }
    parts.push(pieces[0]!);
    yield parts.join('');
    for (let i = 1; i < pieces.length - 1; i++) yield pieces[i]!;
    parts = [pieces[pieces.length - 1]!];
  }
  yield parts.join('');
}

async function entries(dir: string) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

const MAX_SUBAGENT_DEPTH = 4;

async function jsonlUnder(dir: string, depth = 0): Promise<string[]> {
  if (depth >= MAX_SUBAGENT_DEPTH) return [];
  const found: string[] = [];
  for (const e of await entries(dir)) {
    if (e.isSymbolicLink()) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) found.push(...await jsonlUnder(full, depth + 1));
    else if (e.isFile() && e.name.endsWith('.jsonl')) found.push(full);
  }
  return found.sort();
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function readUsage(raw: any): Usage {
  const written = num(raw.cache_creation_input_tokens);
  const write1h = num(raw.cache_creation?.ephemeral_1h_input_tokens);
  // Phần ghi đệm không rõ loại được tính theo giá 5 phút.
  const write5m = Math.max(num(raw.cache_creation?.ephemeral_5m_input_tokens), written - write1h);
  return {
    input: num(raw.input_tokens),
    output: num(raw.output_tokens),
    write5m,
    write1h,
    read: num(raw.cache_read_input_tokens),
    webSearches: num(raw.server_tool_use?.web_search_requests),
  };
}

// Lệnh có sẵn của Claude Code chạy trên máy, không phải lời giao việc.
const LOCAL = /^\s*(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>\/(?:usage|clear|cost|status|context|config|help|model|effort|exit|compact)<|^\s*<local-command-/;
// Dấu hiệu máy ghi khi người dùng bấm ngắt.
const INTERRUPT = '[Request interrupted by user';

const textsOf = (content: unknown): string[] => (typeof content === 'string'
  ? [content]
  : Array.isArray(content) ? content.flatMap((b: any) => (b?.type === 'text' && typeof b.text === 'string' ? [b.text] : [])) : []);

const isInterrupt = (r: any): boolean => r.toolUseResult?.interrupted === true || !!r.interruptedMessageId ||
  textsOf(r.message?.content).some((t) => t.startsWith(INTERRUPT));

/** Một lời giao việc mới: người dùng gõ (hoặc xếp hàng) câu lệnh, hoặc chạy lệnh "!". */
function startsCommand(r: any): boolean {
  if (r.type !== 'user' || r.isMeta || r.isSidechain || r.isCompactSummary || r.toolUseResult !== undefined) return false;
  const texts = textsOf(r.message?.content);
  if (texts.some((t) => LOCAL.test(t) || t.startsWith(INTERRUPT))) return false;
  // 'sdk': chế độ không tương tác (claude -p), mỗi lần gọi là một lệnh.
  if (r.promptSource === 'typed' || r.promptSource === 'queued' || r.promptSource === 'sdk' || r.origin?.kind === 'human') return true;
  // Chỉ nhìn thẻ đánh dấu ở đầu dòng, không giữ phần còn lại.
  const content = r.message?.content;
  return !r.promptSource && typeof content === 'string' && content.startsWith('<bash-input>');
}

const imagesIn = (content: unknown): number => (Array.isArray(content)
  ? content.reduce((a: number, b: any) => a + (b?.type === 'image' ? 1 : b?.type === 'tool_result' ? imagesIn(b.content) : 0), 0)
  : 0);

/** Đếm công cụ đang cài từ bản chụp trong log. Mô tả công cụ chỉ được đo độ dài, không giữ. */
function toolEnv() {
  let loaded: { name: string; mcp: boolean; chars: number }[] = [];
  const deferred = new Set<string>();
  return {
    read(a: any) {
      if (a?.type === 'prompt_snapshot' && Array.isArray(a.tools) && a.tools.length) {
        loaded = a.tools.map((t: any) => ({ name: str(t?.name), mcp: !!t?.server || str(t?.name).startsWith('mcp__'), chars: JSON.stringify(t?.schema ?? t ?? '').length }));
      } else if (a?.type === 'deferred_tools_delta') {
        for (const n of Array.isArray(a.addedNames) ? a.addedNames : []) deferred.add(str(n));
        for (const n of Array.isArray(a.removedNames) ? a.removedNames : []) deferred.delete(str(n));
      }
    },
    now(): ToolEnv | undefined {
      // Chưa thấy bản chụp phần nạp sẵn thì chưa biết: không ghi số thiếu.
      if (!loaded.length) return undefined;
      const own = new Set(loaded.map((t) => t.name));
      const waiting = [...deferred].filter((n) => !own.has(n));
      const mcp = [...loaded.filter((t) => t.mcp).map((t) => t.name), ...waiting.filter((n) => n.startsWith('mcp__'))];
      const chars = loaded.reduce((a, t) => a + t.chars, 0) + waiting.reduce((a, n) => a + n.length + 1, 0);
      return { tools: loaded.length + waiting.length, mcpTools: mcp.length, mcpServers: new Set(mcp.map((n) => n.split('__')[1] ?? n)).size, toolTokens: Math.ceil(chars / 3) };
    },
  };
}

export interface ReadOptions {
  /** Chỉ đọc đúng các file phiên chính này (kèm agent con của chúng). */
  sessionFiles?: string[];
}

async function agentMeta(file: string): Promise<AgentDraft> {
  const id = path.basename(file, '.jsonl');
  try {
    const meta = JSON.parse(await readFile(file.slice(0, -'.jsonl'.length) + '.meta.json', 'utf8'));
    return { id, agentType: str(meta?.agentType) };
  } catch { return { id, agentType: '' }; }
}

export async function readHistory(projectsDir: string, options: ReadOptions = {}): Promise<Report> {
  const turns = new Map<string, Turn>();
  const drafts: ProjectDraft[] = [];
  const compactions: Compaction[] = [];
  let files = 0, badLines = 0, duplicateLines = 0, anonymous = 0;

  const costStates: CostState[] = [];
  const uses = new Map<string, ToolUse>();
  const notes = new Map<string, SessionNotes>();
  const notesOf = (session: string) => {
    let n = notes.get(session);
    if (!n) notes.set(session, n = { recaps: [], summaries: [] });
    return n;
  };

  async function readLog(file: string, project: ProjectDraft, byPrompt: Map<string, Command>, agent: AgentDraft | undefined, keys: Set<string>) {
    files++;
    const isSubagent = agent !== undefined;
    let current: Command | undefined;
    let lastTime = '';
    // Ảnh còn trong ngữ cảnh (về 0 sau compact) và công cụ đang cài, theo file đang đọc.
    let images = 0;
    const env = toolEnv();
    let answered: Command | undefined;
    for await (const line of lines(file)) {
      if (!line.trim()) continue;
      let r: any;
      // Không in lỗi của JSON.parse: thông báo lỗi có thể chứa nội dung dòng.
      try { r = JSON.parse(line); } catch { badLines++; continue; }
      if (!r || typeof r !== 'object') { badLines++; continue; }
      if (!project.cwd && !isSubagent) project.cwd = str(r.cwd);

      if (r.type === 'cost-state' && !isSubagent) {
        const usd = num(r.totalCostUSD);
        if (usd > 0) costStates.push({ sessionId: str(r.sessionId), usd, from: num(r.startTime), until: lastTime, keys });
        continue;
      }

      if (r.type === 'system' && r.subtype === 'compact_boundary' && !isSubagent) {
        compactions.push({
          sessionId: str(r.sessionId), time: str(r.timestamp), postTokens: num(r.compactMetadata?.postTokens),
          preTokens: num(r.compactMetadata?.preTokens), trigger: str(r.compactMetadata?.trigger),
        });
        images = 0;
        continue;
      }

      if (r.type === 'attachment') {
        if (!isSubagent) {
          env.read(r.attachment);
          // Bản chụp công cụ thường được ghi SAU lượt trả lời đầu của phiên.
          if (current && answered === current && !current.env) { const e = env.now(); if (e) current.env = e; }
        }
        continue;
      }
      if (r.type === 'system' && r.subtype === 'turn_duration' && !isSubagent) {
        if (current) current.durationMs += num(r.durationMs);
        continue;
      }

      if (r.type === 'ai-title' && !isSubagent) {
        if (str(r.aiTitle)) notesOf(str(r.sessionId)).title = clip(str(r.aiTitle));
        continue;
      }
      if (r.type === 'system' && r.subtype === 'away_summary' && !isSubagent) {
        if (str(r.content)) notesOf(str(r.sessionId)).recaps.push({ time: str(r.timestamp), text: clip(str(r.content)) });
        continue;
      }

      if (r.type === 'user') {
        if (r.isCompactSummary && !isSubagent) {
          notesOf(str(r.sessionId)).summaries.push({ time: str(r.timestamp), chars: textsOf(r.message?.content).join('').length });
        }
        for (const b of Array.isArray(r.message?.content) ? r.message.content : []) {
          const use = b?.type === 'tool_result' ? uses.get(str(b.tool_use_id)) : undefined;
          if (use) readToolResult(use, b, r.toolUseResult);
        }
        const promptId = str(r.promptId);
        if (!isSubagent && current && isInterrupt(r)) current.interrupted = true;
        if (isSubagent) {
          current = byPrompt.get(promptId) ?? current;
        } else if (startsCommand(r)) {
          const time = str(r.timestamp);
          current = {
            id: promptId || `${str(r.sessionId)}@${time}`,
            sessionId: str(r.sessionId), start: time, end: time, totals: emptyTotals(),
            signals: readSignals(r.message?.content), steps: [], agents: [], labels: [], tools: [], interrupted: false,
            images, imagesEnd: images, durationMs: 0,
          };
          current.images += imagesIn(r.message?.content);
          project.commands.push(current);
          if (promptId) byPrompt.set(promptId, current);
        } else if (promptId) {
          // Thông báo hệ thống, kết quả công cụ...: vẫn thuộc lệnh đang chạy.
          const known = byPrompt.get(promptId);
          if (known) current = known;
          else if (current) byPrompt.set(promptId, current);
        }
        if (!isSubagent && !r.isCompactSummary) {
          images += imagesIn(r.message?.content);
          if (current) current.imagesEnd = images;
        }
        continue;
      }

      if (r.type !== 'assistant' || !r.message?.usage) continue;
      const usage = readUsage(r.message.usage);
      if (Object.values(usage).every((v) => v === 0)) continue;
      const id = str(r.message.id), requestId = str(r.requestId);
      const key = id || requestId ? `${id}\u0000${requestId}` : `dong-${anonymous++}`;
      const content = Array.isArray(r.message.content) ? r.message.content : [];
      const calls: any[] = content.filter((b: any) => b?.type === 'tool_use');
      const toolIds: string[] = calls.map((b) => str(b.id));
      for (const b of calls) if (!uses.has(str(b.id))) uses.set(str(b.id), readToolUse(b, str(r.timestamp), project.cwd || str(r.cwd)));
      const labels = textsOf(content).flatMap((t) => parseLabels(t, str(r.timestamp)));
      if (!isSubagent && current) { answered = current; if (!current.env) { const e = env.now(); if (e) current.env = e; } }
      project.sessions.add(str(r.sessionId));
      keys.add(key);
      if (!isSubagent && str(r.timestamp) > lastTime) lastTime = str(r.timestamp);

      const seen = turns.get(key);
      if (seen) {
        // Cùng một lượt ghi nhiều dòng (hoặc bị chép sang phiên khác): giữ bộ số lớn nhất, đếm một lần.
        duplicateLines++;
        if (usage.output > seen.usage.output) seen.usage = usage;
        for (const t of toolIds) seen.tools.add(t);
        for (const l of labels) seen.labels.set(JSON.stringify({ ...l, time: '' }), l);
        continue;
      }
      turns.set(key, {
        model: str(r.message.model) || '(không rõ)',
        usage,
        fast: r.message.usage.speed === 'fast',
        time: str(r.timestamp),
        sidechain: isSubagent || r.isSidechain === true,
        tools: new Set(toolIds),
        project,
        command: current,
        key,
        sessionId: str(r.sessionId),
        agent,
        labels: new Map(labels.map((l) => [JSON.stringify({ ...l, time: '' }), l])),
        effort: /^[a-z]{1,10}$/.test(str(r.effort)) ? str(r.effort) : '',
      });
    }
  }

  if (options.sessionFiles) {
    const byDir = new Map<string, ProjectDraft>();
    for (const rawFile of options.sessionFiles) {
      const file = path.resolve(rawFile);
      if (!file.endsWith('.jsonl')) continue;
      const root = path.dirname(file);
      let project = byDir.get(root);
      if (!project) {
        project = { key: path.basename(root), cwd: '', sessions: new Set(), commands: [] };
        byDir.set(root, project);
        drafts.push(project);
      }
      const byPrompt = new Map<string, Command>();
      const keys = new Set<string>();
      try {
        await readLog(file, project, byPrompt, undefined, keys);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      for (const sub of await jsonlUnder(path.join(root, path.basename(file, '.jsonl'), 'subagents'))) {
        await readLog(sub, project, byPrompt, await agentMeta(sub), keys);
      }
    }
  } else {
    for (const dir of (await entries(projectsDir)).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      const project: ProjectDraft = { key: dir.name, cwd: '', sessions: new Set(), commands: [] };
      drafts.push(project);
      const root = path.join(projectsDir, dir.name);
      for (const e of (await entries(root)).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
        const byPrompt = new Map<string, Command>();
        const keys = new Set<string>();
        await readLog(path.join(root, e.name), project, byPrompt, undefined, keys);
        for (const sub of await jsonlUnder(path.join(root, e.name.slice(0, -'.jsonl'.length), 'subagents'))) {
          await readLog(sub, project, byPrompt, await agentMeta(sub), keys);
        }
      }
    }
  }

  linkOrphans(drafts, [...turns.values()]);
  const reconciles = reconcile(costStates, turns);
  return summarize(drafts, [...turns.values()], uses, { files, badLines, duplicateLines, compactions, reconciles, notes });
}

/** Agent con không nối được bằng promptId thì gắn vào lệnh đang chạy lúc nó bắt đầu. */
function linkOrphans(drafts: ProjectDraft[], turns: Turn[]) {
  for (const turn of turns) {
    if (turn.command || !turn.agent) continue;
    turn.command = turn.project.commands
      .filter((c) => c.sessionId === turn.sessionId && c.start <= turn.time)
      .sort((a, b) => a.start.localeCompare(b.start)).pop();
  }
}

/** Mỗi phiên lấy dòng cost-state cuối của mỗi lần chạy, so với tổng các lượt trong cùng khoảng. */
function reconcile(states: CostState[], turns: Map<string, Turn>): Reconcile[] {
  const lastOf = new Map<string, CostState>();
  for (const s of states) lastOf.set(`${s.sessionId}/${s.from}`, s);
  const sums = new Map<string, { log: number; claude: number }>();
  for (const s of lastOf.values()) {
    let log = 0;
    for (const key of s.keys) {
      const t = turns.get(key)!;
      if (t.time <= s.until && Date.parse(t.time) >= s.from) log += costUSD(t.model, t.usage, t.fast) ?? 0;
    }
    const sum = sums.get(s.sessionId) ?? { log: 0, claude: 0 };
    sums.set(s.sessionId, { log: sum.log + log, claude: sum.claude + s.usd });
  }
  return [...sums].map(([sessionId, v]) => {
    const gap = (v.claude - v.log) / v.claude;
    return { sessionId, logUSD: v.log, claudeUSD: v.claude, gap, missing: Math.abs(gap) > MISSING_GAP };
  });
}

function findCacheMisses(commands: Command[], compactions: Compaction[]): CacheMiss[] {
  const bySession = new Map<string, Step[]>();
  for (const c of commands) bySession.set(c.sessionId, [...(bySession.get(c.sessionId) ?? []), ...c.steps]);
  const misses: CacheMiss[] = [];
  for (const [sessionId, steps] of bySession) {
    steps.sort((a, b) => a.time.localeCompare(b.time));
    for (let i = 1; i < steps.length; i++) {
      const before = steps[i - 1]!, now = steps[i]!;
      const written = now.usage.write5m + now.usage.write1h;
      if (now.usage.read >= before.context / 2 || written <= before.context / 2) continue;
      if (compactions.some((c) => c.sessionId === sessionId && c.time > before.time && c.time <= now.time)) continue;
      misses.push({
        sessionId, time: now.time, written, expected: before.context,
        gapSeconds: Math.round((Date.parse(now.time) - Date.parse(before.time)) / 1000),
        modelChanged: before.model !== now.model,
      });
    }
  }
  return misses.sort((a, b) => a.time.localeCompare(b.time));
}

function add(target: Totals, turn: Turn, usd: number | null) {
  const u = turn.usage;
  target.input += u.input;
  target.output += u.output;
  target.write5m += u.write5m;
  target.write1h += u.write1h;
  target.read += u.read;
  target.webSearches += u.webSearches;
  target.turns++;
  if (turn.sidechain) target.subagentTurns++;
  target.toolCalls += turn.tools.size;
  if (usd === null) target.unpricedTurns++;
  else target.usd += usd;
}

const sortByTime = (list: { time: string }[]) => list.sort((a, b) => a.time.localeCompare(b.time));

const localDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');

function summarize(drafts: ProjectDraft[], turns: Turn[], uses: Map<string, ToolUse>, counts: Pick<Report, 'files' | 'badLines' | 'duplicateLines' | 'compactions' | 'reconciles' | 'notes'>): Report {
  const timeline: Report['timeline'] = [];
  const totals = emptyTotals();
  const models = new Map<string, Totals>();
  const projects = new Map<ProjectDraft, Project & { days: Set<string> }>();
  for (const d of drafts) {
    projects.set(d, {
      key: d.key,
      name: d.cwd.split(/[\\/]/).filter(Boolean).pop() || d.key,
      sessions: d.sessions.size,
      activeDays: 0,
      last: '',
      commands: d.commands,
      outside: emptyTotals(),
      totals: emptyTotals(),
      days: new Set(),
    });
  }

  for (const turn of turns) {
    const usd = costUSD(turn.model, turn.usage, turn.fast);
    const project = projects.get(turn.project)!;
    let model = models.get(turn.model);
    if (!model) models.set(turn.model, model = emptyTotals());
    add(totals, turn, usd);
    add(model, turn, usd);
    add(project.totals, turn, usd);
    add(turn.command ? turn.command.totals : project.outside, turn, usd);
    if (turn.time && usd !== null) {
      timeline.push({
        time: turn.time, usd, key: turn.key, sessionId: turn.sessionId,
        commandId: turn.command?.id ?? '', model: turn.model, usage: turn.usage,
      });
    }
    if (turn.command) {
      for (const id of turn.tools) { const use = uses.get(id); if (use) turn.command.tools.push(use); }
      const u = turn.usage;
      const step: Step = {
        time: turn.time, model: turn.model, context: u.input + u.write5m + u.write1h + u.read, output: u.output, usage: u, usd,
        calls: turn.tools.size, ...(turn.effort && { effort: turn.effort }),
      };
      if (!turn.sidechain) {
        turn.command.steps.push(step);
        turn.command.labels.push(...turn.labels.values());
      } else {
        const id = turn.agent?.id ?? 'trong-phien-chinh';
        let agent: Agent | undefined = turn.command.agents.find((a) => a.id === id);
        if (!agent) turn.command.agents.push(agent = { id, agentType: turn.agent?.agentType ?? '', models: [], steps: [], totals: emptyTotals(), labels: [] });
        if (!agent.models.includes(turn.model)) agent.models.push(turn.model);
        agent.steps.push(step);
        agent.labels.push(...turn.labels.values());
        add(agent.totals, turn, usd);
      }
    }
    if (turn.time) {
      project.days.add(localDay(turn.time));
      if (turn.time > project.last) project.last = turn.time;
      if (turn.command && turn.time > turn.command.end) turn.command.end = turn.time;
    }
  }

  const list = [...projects.values()]
    .filter((p) => p.totals.turns > 0)
    .map(({ days, ...p }): Project => ({
      ...p,
      activeDays: days.size,
      // Lệnh không có lượt trả lời nào (bị hủy, hoặc bản chép từ phiên khác) thì bỏ.
      commands: p.commands.filter((c) => c.totals.turns > 0).sort((a, b) => a.start.localeCompare(b.start))
        .map((c) => (sortByTime(c.steps), sortByTime(c.labels), sortByTime(c.tools), c.agents.forEach((a) => (sortByTime(a.steps), sortByTime(a.labels))), c)),
    }))
    .sort((a, b) => b.totals.usd - a.totals.usd);
  timeline.sort((a, b) => a.time.localeCompare(b.time));
  const cacheMisses = findCacheMisses(list.flatMap((p) => p.commands), counts.compactions);
  return { projects: list, models, totals, timeline, cacheMisses, ...counts };
}
