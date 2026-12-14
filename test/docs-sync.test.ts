import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { syncDocs } from '../scripts/sync-docs.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

test('tài liệu docs/01-ke-hoach.md và docs/02-ky-thuat.md khớp 100% với mã nguồn (chạy npm run docs:sync nếu fail)', async () => {
  const res = await syncDocs({ check: true, rootDir: repoRoot });
  assert.equal(
    res.ok,
    true,
    `Tài liệu đang lệch mã nguồn tại: ${res.drifted.map((d) => `${d.file}[${d.block}]`).join(', ')}. Hãy chạy: npm run docs:sync`,
  );
});

test('tài liệu bàn giao không chứa đường dẫn máy cá nhân', async () => {
  for (const rel of ['docs/01-ke-hoach.md', 'docs/02-ky-thuat.md']) {
    const text = await readFile(new URL(`../${rel}`, import.meta.url), 'utf8');
    assert.ok(!/[A-Za-z]:\\Users\\|\/Users\/[A-Za-z0-9._-]+\//.test(text), `phát hiện đường dẫn cá nhân trong ${rel}`);
  }
});
