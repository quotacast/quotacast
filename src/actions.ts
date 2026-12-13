// Đọc một lần dùng công cụ thành CON TRỎ: đường dẫn file, khoảng dòng, tên lệnh, thành công hay lỗi.
// Quy tắc riêng tư: không giữ nội dung file, câu lệnh đầy đủ, tham số hay kết quả.
export type ToolKind = 'read' | 'edit' | 'shell' | 'web' | 'agent' | 'ask' | 'other';

export interface ToolUse {
  name: string;
  kind: ToolKind;
  time: string;
  file?: string;
  lines?: [number, number];
  /** Chỉ tên chương trình và lệnh con, ví dụ "git commit". */
  cmds?: string[];
  ok?: boolean;
  /** Tạo file mới. */
  created?: boolean;
  /** Có viết một file mã (script). */
  script?: boolean;
  /** File được ghi bằng lệnh shell. */
  writes?: string[];
  /** Số ký tự đọc hoặc ghi, đã làm tròn. */
  size?: number;
}

const BY_NAME: Record<string, ToolKind> = {
  Read: 'read', Grep: 'read', Glob: 'read', LS: 'read', NotebookRead: 'read',
  Edit: 'edit', Write: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit',
  Bash: 'shell', PowerShell: 'shell', WebSearch: 'web', WebFetch: 'web',
  Agent: 'agent', Task: 'agent', AskUserQuestion: 'ask',
};

const SCRIPT = /\.(?:[cm]?[jt]sx?|py|sh|ps1|rb|go|rs|sql)$/i;
const SCRIPT_REDIRECT = />\s*["']?[^\s"'|;&<>]+\.(?:[cm]?[jt]s|py|sh|ps1)\b/i;
const WITH_SUB = new Set(['git', 'npm', 'pnpm', 'yarn', 'npx', 'docker', 'gh', 'pip', 'cargo', 'go']);
const READERS = new Set(['cat', 'ls', 'head', 'tail', 'grep', 'rg', 'find', 'wc', 'sed', 'pwd', 'echo', 'tree', 'stat', 'which', 'sort', 'uniq',
  'Get-Content', 'Get-ChildItem', 'Select-String', 'Select-Object', 'Test-Path', 'Measure-Object', 'Format-Table']);
// Từ khóa shell và mã nằm lẫn trong dòng lệnh, không phải tên lệnh.
const KEYWORDS = new Set(['cd', 'Set-Location', 'for', 'do', 'done', 'if', 'then', 'else', 'fi', 'while', 'case', 'esac', 'function', 'try', 'foreach', 'const', 'let', 'return', 'break', 'export']);
const GIT_READ = new Set(['status', 'log', 'diff', 'show', 'branch', 'ls-files', 'rev-parse', 'blame']);

const MAX_CMD = 64_000;
const HEREDOC = /<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?(?:\n[ \t]*\2(?!\w)|$)/g;
const QUOTED = /@'[\s\S]*?'@|@"[\s\S]*?"@|'[^']*'|"(?:\\.|[^"\\])*"/g;

/** Bỏ thân heredoc và mọi chuỗi trong ngoặc: đó là nội dung, không phải tên lệnh. */
const bareCommand = (command: string) => command.slice(0, MAX_CMD).replace(HEREDOC, ' $3\n').replace(QUOTED, ' _ ');

/** Tên các lệnh trong một dòng shell. */
export function commandNames(command: string): string[] {
  const names: string[] = [];
  for (const segment of bareCommand(command).split(/&&|\|\||[;|\n]/)) {
    const words = segment.trim().split(/\s+/).filter((w) => w && !/^[A-Za-z_]\w*=/.test(w));
    const program = words[0]?.split(/[\\/]/).pop()?.replace(/\.exe$/i, '');
    if (!program || !/^[A-Za-z][\w.-]{0,30}$/.test(program) || program === 'cd' || program === 'Set-Location') continue;
    const sub = WITH_SUB.has(program) ? words.slice(1).find((w) => !w.startsWith('-') && w !== '_') : undefined;
    const name = sub && /^[a-z][\w:-]{0,30}$/.test(sub) ? `${program} ${sub}` : program;
    if (!names.includes(name)) names.push(name);
    if (names.length === 8) break;
  }
  return names;
}

const isReader = (name: string) => {
  const [program = '', sub = ''] = name.split(' ');
  return program === 'git' ? GIT_READ.has(sub) : READERS.has(program);
};
/** Ghi ra file (không tính 2>&1 và /dev/null). */
const writesFile = (command: string) => /(^|[^0-9&>])>{1,2}(?![&>])(?!\s*\/dev\/null)/.test(bareCommand(command));

/** Làm tròn còn 2 chữ số có nghĩa. */
export const roundSize = (v: number) => {
  if (!(v > 0)) return 0;
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1);
  return Math.round(v / unit) * unit;
};

const REDIRECT = /(^|[^0-9&>=<-])>{1,2}(?![&>=])\s*([^\s|;&<>()]+)/g;
const PS_WRITE = /\b(?:Set-Content|Add-Content|Out-File)\b(?:\s+-(?:Path|FilePath|LiteralPath))?\s+(?!-)([^\s|;&<>()]+)/gi;
const TEE = /\btee\b(?:\s+-a)?\s+(?!-)([^\s|;&<>()]+)/g;
const SED = /\bsed\s+-i\S*\s+[^|;&\n]*?\s([^\s|;&<>()-][^\s|;&<>()]*)\s*(?=$|[|;&\n])/g;

/** Đường dẫn các file mà một dòng shell ghi ra. Không bắt được file do chương trình tự ghi. */
export function shellWrites(command: string): string[] {
  const quoted: string[] = [];
  const masked = command.slice(0, MAX_CMD).replace(HEREDOC, ' $3\n').replace(QUOTED, (q) => `\u0001${quoted.push(q) - 1}\u0001`);
  const found = new Set<string>();
  for (const rule of [REDIRECT, PS_WRITE, TEE, SED]) {
    for (const m of masked.matchAll(rule)) {
      const raw = m[rule === REDIRECT ? 2 : 1]!;
      const file = raw.replace(/\u0001(\d+)\u0001/g, (_, i) => quoted[Number(i)]!.replace(/^@?['"]|['"]@?$/g, ''));
      // Bỏ thiết bị rỗng, biến chưa biết giá trị và thứ không giống đường dẫn.
      if (/[$\n*?]|^\/dev\/|^nul$/i.test(file) || !/^[^\s]?[^\n]{0,300}$/.test(file) || !/[./\\]/.test(file)) continue;
      found.add(file);
    }
  }
  return [...found].slice(0, 20);
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const count = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);

const relative = (file: string, cwd: string) => {
  const flat = file.replace(/\\/g, '/'), base = cwd.replace(/\\/g, '/').replace(/\/$/, '');
  return base && flat.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? flat.slice(base.length + 1) : flat;
};

export function readToolUse(block: any, time: string, cwd: string): ToolUse {
  const name = str(block?.name), input = block?.input ?? {};
  const use: ToolUse = { name, kind: Object.hasOwn(BY_NAME, name) ? BY_NAME[name]! : 'other', time };
  const file = str(input.file_path) || str(input.notebook_path) || (use.kind === 'read' ? str(input.path) : '');
  if (file) use.file = relative(file, cwd).slice(0, 300);
  if (name === 'Read' && count(input.offset) + count(input.limit)) {
    const from = count(input.offset) || 1;
    use.lines = [from, from + (count(input.limit) || 1) - 1];
  }
  if (use.kind === 'edit' && SCRIPT.test(file)) use.script = true;
  if (use.kind === 'shell') {
    const command = str(input.command);
    const cmds = commandNames(command);
    if (SCRIPT_REDIRECT.test(command.slice(0, MAX_CMD))) use.script = true;
    // Chỉ toàn lệnh xem thì tính là đọc.
    if (cmds.length && cmds.every(isReader) && !writesFile(command)) use.kind = 'read';
    if (cmds.length) use.cmds = cmds;
    const writes = shellWrites(command).map((f) => relative(f, cwd));
    if (writes.length) {
      use.writes = writes;
      const body = (command.match(HEREDOC) ?? []).join('').length;
      if (body) use.size = roundSize(body);
    }
  }
  if (use.kind === 'edit') {
    const parts: unknown[] = Array.isArray(input.edits) ? input.edits.map((e: any) => e?.new_string) : [input.content ?? input.new_string ?? input.new_source];
    const chars = parts.reduce<number>((a, v) => a + str(v).length, 0);
    if (chars) use.size = roundSize(chars);
  }
  return use;
}

/** Ghép kết quả vào lần dùng công cụ: lỗi hay thành công, khoảng dòng đã sửa. */
export function readToolResult(use: ToolUse, block: any, detail: any) {
  // Lệnh shell thoát khác 0 được Claude Code đánh dấu is_error.
  use.ok = block?.is_error !== true && detail?.interrupted !== true;
  if (use.kind === 'read') {
    const content: unknown = block?.content;
    const chars = typeof content === 'string' ? content.length
      : Array.isArray(content) ? content.reduce((a: number, b: any) => a + str(b?.text).length, 0) : 0;
    if (chars) use.size = roundSize(chars);
  }
  if (use.kind !== 'edit') return;
  if (detail?.type === 'create') use.created = true;
  const hunks: any[] = Array.isArray(detail?.structuredPatch) ? detail.structuredPatch.filter((h: any) => count(h?.newStart)) : [];
  if (hunks.length) {
    use.lines = [Math.min(...hunks.map((h) => count(h.newStart))), Math.max(...hunks.map((h) => count(h.newStart) + Math.max(0, count(h.newLines) - 1)))];
  }
}
