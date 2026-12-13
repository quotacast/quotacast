import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectDirName } from '../src/overhead-real.ts';

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), 'utf8');
const json = (p: string) => JSON.parse(read(p));

test('plugin: tên và phiên bản khớp package.json; marketplace trỏ đúng plugin', () => {
  const plugin = json('.claude-plugin/plugin.json'), pkg = json('package.json'), market = json('.claude-plugin/marketplace.json');
  assert.equal(plugin.name, 'quotacast');
  assert.equal(plugin.version, pkg.version);
  assert.equal(plugin.license, pkg.license);
  assert.ok(market.plugins.some((p: { name: string; source: string }) => p.name === plugin.name && p.source === './'));
});

test('plugin: hook chạy node không qua shell, đường dẫn đi qua CLAUDE_PLUGIN_ROOT với dấu gạch chéo (macOS, Linux, Windows như nhau)', () => {
  const hooks = json('hooks/hooks.json').hooks;
  assert.deepEqual(Object.keys(hooks).sort(), ['PostToolBatch', 'Stop', 'UserPromptSubmit']);
  for (const list of Object.values<any[]>(hooks)) {
    for (const h of list.flatMap((x) => x.hooks)) {
      assert.equal(h.command, 'node');
      assert.deepEqual(h.args, ['${CLAUDE_PLUGIN_ROOT}/src/cli.ts', 'hook']);
      assert.ok(!JSON.stringify(h).includes(String.fromCharCode(92)), 'không dùng dấu gạch ngược');
    }
  }
  // File chạy được có thật (không cần bước build): plugin chạy thẳng từ mã nguồn.
  assert.match(read('src/cli.ts'), /hook/);
  assert.match(json('package.json').engines.node, />=22\.18/);
});

test('plugin: lệnh /tf có trong plugin và chỉ báo hook chưa chạy (không gọi công cụ nào)', () => {
  const text = read('commands/tf.md');
  assert.match(text, /quotacast hook is not active/);
  assert.match(text, /disable-model-invocation: true/);
});

test('đường dẫn kiểu macOS/Linux: tên thư mục lịch sử suy ra đúng (chưa thử trên máy thật)', () => {
  assert.equal(projectDirName('/Users/ten/du-an'), '-Users-ten-du-an');
  assert.equal(projectDirName('/home/ten/my project'), '-home-ten-my-project');
});
