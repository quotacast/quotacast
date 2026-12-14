#!/usr/bin/env node
import { agQuotaReport, parseAgUsage, readAgSamples, saveAgSample, type AgQuotaSample } from './antigravity-quota.ts';
import { agStatusLineFull, agWalkForward, agWalkForwardText, type AgStatusOptions } from './antigravity-status.ts';
import { defaultAntigravityDir, readAntigravityHistory } from './antigravity.ts';
import { antigravityProjectTable, burnRateLines } from './burn.ts';
import { DEFAULTS, readConfig } from './config.ts';
import type { Lang } from './messages.ts';
import { tuning } from './forecast.ts';
import { parseArgs } from 'node:util';
import { backtestReport, quotaReport } from './backtest-format.ts';
import { compare, comparisonText } from './backtest-new.ts';
import { buildItems, runBacktest } from './backtest.ts';
import { dataReport } from './data-format.ts';
import { commandTable, modelTable, projectTable } from './format.ts';
import { handleHook } from './hooks.ts';
import { experimentText, NEW_SINCE, readMarks } from './experiment.ts';
import { measuredRates, newPolicy, oldPolicy, overhead, ruleSection, type Overhead } from './overhead.ts';
import { readFile } from 'node:fs/promises';
import { defaultProjectsDir, readHistory } from './history.ts';
import { ALIASES, runControl } from './control.ts';
import { defaultStoreDir, readSamples } from './limits.ts';
import { convert } from './quota.ts';
import { statusLine } from './statusline.ts';
import { learnAll, learnReport, loadDataset } from './store.ts';

const HELP = `quotacast: token usage & quota forecast from local Claude Code or Antigravity history (read-only, local-only)

  du-an              cost by project / conversation (default)
  lenh <project>     cost per command for a project / conversation
  mo-hinh            full token totals by model, for cross-checking
  quota              % of usage limit recorded most recently (alias: han-muc)
  log-quota          record % quota from stdin (Claude Code statusLine or agy usage --json pipe) (alias: ghi-han-muc)
  statusline         print 1-line status bar (quota + next-task forecast)
  du-bao-thu         run backtest forecast on past history and score it
  du-bao-moi         backtest current forecast method against baseline
  quy-doi            estimate conversion from usage cost to 5-hour limit %
  hoc                scan history and save numeric session digests to store
  so-do              per-command breakdown: 4 token kinds, subagents, events, limit %

  bien-so            test variables on new commands (--tu, --den set time window)
  telemetry show     preview content-free metrics (nothing sent); reset-id: rotate machine id
  labels [project]   measure [tf] label coverage (alias: nhan)
  overhead [days|ISO] real tool overhead in current project (default 7 days)
  chi-phi-cong-cu    simulate tool overhead (reads CLAUDE.md in cwd)
                     --truoc <old CLAUDE.md> to compare against previous rules
  dont-ask on|off    disable or enable blocking prompt before commands exceeding remaining limit
  config [k=v]       view or change settings, e.g. big-command=0.25 (alias: cau-hinh)
  setup-statusline   add or update quotacast statusLine in ~/.claude/settings.json
  remove-statusline  remove quotacast statusLine from ~/.claude/settings.json
  hook               Claude Code hook entrypoint (reads JSON from stdin)

  --provider <name>      data source: claude (default) or antigravity
  --dir <path>           history directory (Claude Code projects or Antigravity brain)
  --conversation <id>    current conversation id (for Antigravity statusline/log-quota)
  --prompt <text>        current prompt text for language detection (or QUOTACAST_PROMPT env)
  --bench                tag benchmark session (or QUOTACAST_BENCH=1) to exclude from real history
  --gom-bench            include benchmark data in bien-so / du-bao-thu / du-bao-moi
  --so <n>               number of recent commands to show (default 20, 0 = all)
  --kho <path>           local store directory (default ~/.token-forecast)`;

const HELP_VI = `quotacast: bảng chi phí token từ lịch sử Claude Code hoặc Antigravity (chỉ đọc, chạy trên máy)

  du-an              chi phí theo dự án / hội thoại (mặc định)
  lenh <tên dự án>   chi phí theo từng lệnh của một dự án / hội thoại
  mo-hinh            số đầy đủ theo mô hình, để đối chiếu
  quota              % hạn mức đã dùng, theo số ghi được gần nhất (tên phụ: han-muc)
  log-quota          ghi % hạn mức từ stdin (Claude Code statusLine hoặc pipe agy usage --json) (tên phụ: ghi-han-muc)
  statusline         xem nhanh thanh trạng thái 1 dòng (hạn mức + dự báo lệnh tới)
  du-bao-thu         chạy thử dự báo trên lịch sử cũ và chấm điểm
  du-bao-moi         chạy thử cách dự báo hiện tại, so với Việc 4
  quy-doi            thử quy đổi chi phí sang % hạn mức 5 giờ
  hoc                đọc toàn bộ lịch sử, ghi bản tóm tắt (chỉ số) vào kho
  so-do              bảng đo từng lệnh: 4 loại token, agent con, sự kiện, % hạn mức

  bien-so            thử từng biến số trên lệnh mới (--tu, --den đổi khoảng thời gian)
  telemetry show     xem trước số liệu không nội dung (CHƯA gửi gì); reset-id: đổi mã máy
  labels [dự án]     đo việc gắn nhãn [tf] (tên phụ: nhan)
  overhead [ngày|ISO] chi phí THẬT của công cụ ở dự án hiện tại (mặc định 7 ngày)
  chi-phi-cong-cu    ước tính công cụ tự tốn bao nhiêu (đọc CLAUDE.md ở thư mục hiện tại)
                     --truoc <file CLAUDE.md cũ> để so với cách cũ
  dont-ask on|off    tắt hoặc bật việc hỏi trước khi chạy lệnh vượt phần còn lại
  config [k=v]       xem hoặc đổi cấu hình, ví dụ big-command=0.25 (tên phụ: cau-hinh)
  setup-statusline   tự thêm statusLine của quotacast vào ~/.claude/settings.json
  remove-statusline  gỡ statusLine của quotacast khỏi ~/.claude/settings.json
  hook               dùng làm hook của Claude Code (đọc JSON từ đầu vào)

  --provider <tên>       nguồn dữ liệu: claude (mặc định) hoặc antigravity
  --dir <thư mục>        thư mục lịch sử cần đọc (projects của Claude Code hoặc brain của Antigravity)
  --conversation <id>    mã hội thoại hiện tại (dùng cho statusline/log-quota Antigravity)
  --prompt <chuỗi>       lời giao việc hiện tại để trích ngôn ngữ (hoặc biến môi trường QUOTACAST_PROMPT)
  --bench                gắn thẻ phiên bài test (hoặc QUOTACAST_BENCH=1) để tách khỏi lịch sử thật
  --gom-bench            tính gộp cả dữ liệu bài test khi chạy bien-so / du-bao-thu / du-bao-moi
  --so <n>               số lệnh gần nhất cần hiện (mặc định 20, 0 = tất cả)
  --kho <thư mục>        nơi lưu số hạn mức (mặc định ~/.token-forecast)`;

let currentLang: Lang = DEFAULTS.ngon_ngu;
const msg = (vi: string, en: string, lang: Lang = currentLang) => (lang === 'vi' ? vi : en);
const helpOf = (lang: Lang = currentLang) => (lang === 'vi' ? HELP_VI : HELP);

function earlyStoreFromArgv(argv: string[]): string {
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--kho' && argv[i + 1]) return argv[i + 1]!;
    if (arg.startsWith('--kho=') && arg.length > 6) return arg.slice(6);
  }
  return defaultStoreDir();
}

const MAX_STDIN = 5 * 1024 * 1024;

async function readStdin(): Promise<string> {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > MAX_STDIN) throw new Error('stdin too large');
  }
  return text;
}

/** Hook không bao giờ được làm hỏng phiên làm việc: lỗi gì cũng thoát bình thường, không in nội dung. */
async function runHook(store: string): Promise<number> {
  try {
    const input = JSON.parse((await readStdin()).replace(/^\uFEFF/, ''));
    const output = await handleHook(input, { store, now: new Date() });
    if (output) console.log(JSON.stringify(output));
  } catch (error) {
    console.error(msg(`quotacast: hook lỗi (${(error as Error).name})`, `quotacast: hook error (${(error as Error).name})`));
  }
  return 0;
}

/** Thanh trạng thái chỉ hiện khi lệnh thoát bình thường. */
async function recordLimits(store: string): Promise<number> {
  let raw = '';
  try { raw = await readStdin(); } catch { /* đầu vào quá lớn: bỏ qua, vẫn in dòng trạng thái */ }
  console.log(await statusLine(raw, store, new Date()));
  return 0;
}

/** Ghi hạn mức Antigravity từ đầu ra JSON của `agy usage --json` pipe qua stdin (không gọi mạng). */
async function recordAgLimits(store: string, brainDir: string, options: AgStatusOptions, bench = false): Promise<number> {
  let raw = '';
  try { raw = await readStdin(); } catch { /* đầu vào quá lớn: bỏ qua */ }
  const now = new Date();
  const config = await readConfig(store);
  const sample = parseAgUsage(raw, now, { bench });
  let samples: AgQuotaSample[] = sample ? [sample] : [];
  let failed = false;
  try {
    if (sample) await saveAgSample(store, sample);
    const saved = await readAgSamples(store);
    samples = saved.length ? saved : samples;
  } catch { failed = true; }
  const report = await readAntigravityHistory(brainDir).catch(() => null);
  const suffix = failed ? (config.ngon_ngu === 'vi' ? ' (không ghi được file)' : ' (cannot write file)') : '';
  console.log(`${agStatusLineFull(samples, report, config, now, options).line}${suffix}`);
  return 0;
}

/** Xem nhanh thanh trạng thái 1 dòng của Antigravity từ các mốc đã lưu và transcript cục bộ. */
async function showAgStatusLine(store: string, brainDir: string, options: AgStatusOptions): Promise<number> {
  const now = new Date();
  const [config, samples, report] = await Promise.all([
    readConfig(store),
    readAgSamples(store),
    readAntigravityHistory(brainDir).catch(() => null),
  ]);
  console.log(agStatusLineFull(samples, report, config, now, options).line);
  return 0;
}

type Provider = 'claude' | 'antigravity';

async function main(): Promise<number> {
  currentLang = (await readConfig(earlyStoreFromArgv(process.argv)).catch(() => DEFAULTS)).ngon_ngu;
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { provider: { type: 'string' }, dir: { type: 'string' }, conversation: { type: 'string' }, prompt: { type: 'string' }, bench: { type: 'boolean' }, 'gom-bench': { type: 'boolean' }, so: { type: 'string' }, kho: { type: 'string' }, tu: { type: 'string' }, den: { type: 'string' }, truoc: { type: 'string' }, 'khong-hieu-chinh': { type: 'boolean' }, help: { type: 'boolean' } },
  });
  const store = values.kho ?? defaultStoreDir();
  currentLang = (await readConfig(store).catch(() => DEFAULTS)).ngon_ngu;
  if (values.bench) process.env.QUOTACAST_BENCH = '1';
  const includeBench = values['gom-bench'] === true;
  const [typed = 'du-an', name] = positionals;
  // Tên tiếng Việt cũ là tên phụ (thanh trạng thái chung vẫn gọi "ghi-han-muc").
  const command = Object.hasOwn(ALIASES, typed) ? ALIASES[typed]! : typed;
  const limit = Number(values.so ?? (positionals[0] === 'telemetry' ? 1 : 20));
  if (values.help) { console.log(helpOf()); return 0; }
  const rawProvider = (values.provider ?? 'claude').toLowerCase();
  if (rawProvider !== 'claude' && rawProvider !== 'antigravity') {
    console.error(msg(
      `Nguồn dữ liệu không hỗ trợ: ${values.provider}. Hỗ trợ: claude, antigravity.`,
      `Unsupported provider: ${values.provider}. Supported: claude, antigravity.`,
    ));
    return 1;
  }
  const provider: Provider = rawProvider;
  if (!['du-an', 'lenh', 'mo-hinh', 'quota', 'log-quota', 'statusline', 'setup-statusline', 'remove-statusline', 'dont-ask', 'config', 'labels', 'du-bao-thu', 'du-bao-moi', 'quy-doi', 'hoc', 'so-do', 'hook', 'chi-phi-cong-cu', 'overhead', 'bien-so', 'telemetry'].includes(command) || !Number.isInteger(limit) || limit < 0 ||
      (command === 'lenh' && !name)) {
    console.error(helpOf());
    return 1;
  }

  const agPrompt = values.prompt ?? process.env.QUOTACAST_PROMPT;
  const agStatusOpts: AgStatusOptions = {
    ...(values.conversation && { conversationId: values.conversation }),
    ...(agPrompt && { prompt: agPrompt }),
    ...(includeBench && { includeBench: true }),
  };
  if (provider === 'antigravity' && command === 'log-quota') return recordAgLimits(store, values.dir ?? defaultAntigravityDir(), agStatusOpts, values.bench === true);
  if (provider === 'antigravity' && command === 'statusline') return showAgStatusLine(store, values.dir ?? defaultAntigravityDir(), agStatusOpts);
  if (provider === 'antigravity' && command === 'quota') {
    const config = await readConfig(store);
    console.log(agQuotaReport(await readAgSamples(store), new Date(), config.ngon_ngu));
    return 0;
  }
  if (provider === 'antigravity' && command === 'quy-doi') {
    console.log(msg(
      'Hãy ghi mốc bằng `agy usage --json | node src/cli.ts log-quota --provider antigravity` và xem thanh trạng thái quy đổi bằng `statusline --provider antigravity`.',
      'Record quota samples with `agy usage --json | node src/cli.ts log-quota --provider antigravity` and view conversion status with `statusline --provider antigravity`.',
    ));
    return 0;
  }
  if (command === 'log-quota') return recordLimits(store);
  if (command === 'statusline') {
    console.log(await statusLine('', store, new Date()));
    return 0;
  }

  if (command === 'hook') return runHook(store);
  if (['quota', 'dont-ask', 'config', 'labels', 'telemetry', 'overhead', 'setup-statusline', 'remove-statusline'].includes(command)) {
    const extra = command === 'telemetry' && positionals[1] === 'show' ? [String(limit || 1_000_000)] : [];
    const result = await runControl([command, ...positionals.slice(1), ...extra], store, new Date());
    (result.ok ? console.log : console.error)(result.text);
    return result.ok ? 0 : 1;
  }
  if (command === 'chi-phi-cong-cu') {
    const data = await loadDataset(store), records = data.records;
    const ruleOf = async (file: string) => ruleSection(await readFile(file, 'utf8').catch(() => ''));
    const rule = await ruleOf('CLAUDE.md');
    const oldRule = values.truoc ? await ruleOf(values.truoc) : '';
    const { missing, compacts, proposals } = measuredRates(data);
    const pct = (v: number) => {
      const s = `${(v * 100).toFixed(2)}%`;
      return currentLang === 'vi' ? s.replace('.', ',') : s;
    };
    console.log(msg(
      `Ước tính mô phỏng trên ${records.length} lệnh trong kho (3 ký tự = 1 token). Thanh trạng thái và hook không tốn token nào.`,
      `Simulated estimate across ${records.length} stored commands (3 chars = 1 token). Status line and hooks use 0 tokens.`,
    ));
    console.log(msg(
      `Đo được: thiếu nhãn tạm ${pct(missing)}; số lần compact bằng ${pct(compacts)} số lệnh; lệnh có dòng báo giá ${pct(proposals)}.`,
      `Measured: missing draft label ${pct(missing)}; compactions ${pct(compacts)} of commands; commands with quote line ${pct(proposals)}.`,
    ));
    const show = (label: string, o: Overhead) => {
      const part = (v: number) => pct(v / o.totalUSD);
      console.log(msg(
        `${label}: tổng ${pct(o.share)}, mức giữa mỗi lệnh ${pct(o.medianShare)} — quy tắc ${part(o.parts.rule)}, dòng nhắc ${part(o.parts.reminder)}, dòng nhãn ${part(o.parts.labels)}, bổ sung nhãn ${part(o.parts.retry)}`,
        `${label}: total ${pct(o.share)}, median per command ${pct(o.medianShare)} — rules ${part(o.parts.rule)}, reminder ${part(o.parts.reminder)}, labels ${part(o.parts.labels)}, retry ${part(o.parts.retry)}`,
      ));
    };
    for (const rate of [...new Set([0, missing, 0.2, 1])]) {
      console.log(msg(
        `--- thiếu nhãn ${pct(rate)}${rate === missing ? ' (mức đo được)' : ''}`,
        `--- missing labels ${pct(rate)}${rate === missing ? ' (measured)' : ''}`,
      ));
      if (oldRule) show(msg('  Trước', '  Before'), overhead(records, oldRule, oldPolicy(rate)));
      show(msg('  Sau', '  After'), overhead(records, rule, newPolicy(rate, compacts, proposals)));
    }
    return 0;
  }
  if (command === 'so-do') {
    console.log(dataReport(await loadDataset(store), limit));
    return 0;
  }

  if (command === 'bien-so') {
    if (values['khong-hieu-chinh']) tuning.calibrate = false;
    if (provider === 'antigravity') {
      const dir = values.dir ?? defaultAntigravityDir();
      const [config, samples, report] = await Promise.all([
        readConfig(store),
        readAgSamples(store),
        readAntigravityHistory(dir),
      ]);
      if (report.projects.length === 0) {
        console.error(msg(`Không tìm thấy lịch sử trong: ${dir}`, `No history found in: ${dir}`));
        return 1;
      }
      const res = agWalkForward(report, samples, {
        ...(values.tu && { since: values.tu }),
        ...(values.den && { until: values.den }),
        minGroup: config.nhom_toi_thieu,
        includeBench,
        config,
      });
      console.log(agWalkForwardText(res));
      return 0;
    }
    console.log(experimentText(await loadDataset(store), await readMarks(store), values.tu ?? NEW_SINCE, values.den, includeBench));
    return 0;
  }

  const dir = values.dir ?? (provider === 'antigravity' ? defaultAntigravityDir() : defaultProjectsDir());
  if (command === 'hoc') {
    const list = provider === 'antigravity'
      ? await learnReport(await readAntigravityHistory(dir), store)
      : await learnAll(dir, store);
    const count = list.reduce((a, d) => a + d.records.length, 0);
    console.log(msg(
      `Đã ghi ${list.length} phiên, ${count} lệnh vào ${store}.`,
      `Saved ${list.length} sessions, ${count} commands to ${store}.`,
    ));
    return 0;
  }
  const report = provider === 'antigravity' ? await readAntigravityHistory(dir) : await readHistory(dir);
  if (report.projects.length === 0) {
    console.error(msg(`Không tìm thấy lịch sử trong: ${dir}`, `No history found in: ${dir}`));
    return 1;
  }

  if (command === 'du-bao-thu') {
    const { items, skipped } = buildItems(report, { includeBench });
    if (items.length === 0) {
      console.log(msg(
        `Không đủ lệnh có giá mô hình để chạy dự báo thử (bỏ ${skipped.unpriced} lệnh chưa biết giá, ${skipped.noMainStep} lệnh không có bước chính).`,
        `Not enough priced commands to run backtest (skipped ${skipped.unpriced} unpriced, ${skipped.noMainStep} without main steps).`,
      ));
      return 0;
    }
    console.log(backtestReport(items, runBacktest(items, report.compactions), skipped, await readSamples(store)));
  } else if (command === 'du-bao-moi') console.log(comparisonText(compare(report, values.tu, includeBench)));
  else if (command === 'quy-doi') console.log(quotaReport(convert(await readSamples(store), report.timeline)));
  else if (command === 'du-an') console.log(provider === 'antigravity' ? antigravityProjectTable(report) : projectTable(report));
  else if (command === 'mo-hinh') console.log(modelTable(report));
  else {
    const wanted = name!.toLowerCase();
    const exactMatch = report.projects.filter((p) => p.key.toLowerCase() === wanted || p.name.toLowerCase() === wanted);
    const matches = exactMatch.length ? exactMatch : report.projects.filter((p) => p.key.toLowerCase().includes(wanted));
    if (matches.length !== 1) {
      console.error(matches.length
        ? msg('Nhiều dự án khớp, hãy ghi rõ hơn:', 'Multiple projects match, please be more specific:')
        : msg('Không có dự án này. Các dự án:', 'Project not found. Available projects:'));
      for (const p of matches.length ? matches : report.projects) console.error(`  ${p.key}`);
      return 1;
    }
    const target = matches[0]!;
    if (provider === 'antigravity') {
      const singleReport = { ...report, projects: [target], totals: target.totals };
      console.log([commandTable(report, target, limit), '', ...burnRateLines(singleReport)].join('\n'));
    } else {
      console.log(commandTable(report, target, limit));
    }
  }
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`${msg('Lỗi', 'Error')}: ${(error as Error).message}`);
  process.exitCode = 1;
}
