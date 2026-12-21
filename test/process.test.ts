// Checks command timeout cleanup and the output/error contract shared by CLI callers.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { run } from '../src/process.ts';

test('a shell timeout stops descendants and rejects without waiting for their pipes', { skip: process.platform === 'win32' }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'command-timeout-'));
  try {
    await writeFile(join(directory, 'child.cjs'), `
const fs = require('node:fs');
process.on('SIGTERM', () => {});
setTimeout(() => fs.writeFileSync('late-write', 'changed'), 1500);
setTimeout(() => process.exit(0), 2500);
`);
    const started = performance.now();
    const node = "'" + process.execPath.replaceAll("'", "'\\''") + "'";
    await assert.rejects(run(`${node} child.cjs & wait`, [], { cwd: directory, shell: true, timeoutMs: 300 }), /did not end within/);
    assert.ok(performance.now() - started < 1500, 'timeout must not wait for descendants to close inherited pipes');
    await new Promise(resolve => setTimeout(resolve, 1700));
    await assert.rejects(readFile(join(directory, 'late-write')), { code: 'ENOENT' });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('direct commands preserve input, accepted exit codes and error output', async () => {
  assert.equal(await run(process.execPath, ['-e', "process.stdin.pipe(process.stdout); process.on('beforeExit', () => process.exit(6))"], { input: 'saved', okCodes: [6], timeoutMs: 5000 }), 'saved');
  await assert.rejects(run(process.execPath, ['-e', "console.error('specific failure'); process.exit(17)"], { timeoutMs: 5000 }), /specific failure/);
});

test('a direct command that ignores SIGTERM is killed after a bounded grace period', async () => {
  const started = performance.now();
  await assert.rejects(run(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { timeoutMs: 300 }), /did not end within/);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 3000, `unexpected timeout duration: ${elapsed} ms`);
  if (process.platform !== 'win32') assert.ok(elapsed >= 1200, 'allow the grace period before forcing termination');
});

test('direct commands can flush their output during graceful shutdown but still time out', { skip: process.platform === 'win32' }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'command-shutdown-'));
  try {
    for (const exitCode of [0, 6]) {
      const outputFile = join(directory, `output-${exitCode}.jsonl`);
      await assert.rejects(run(process.execPath, ['-e', `
process.on('SIGTERM', () => setTimeout(() => {
  process.stdout.write(JSON.stringify({ shutdown: 'saved' }) + '\\n', () => process.exit(${exitCode}));
}, 100));
setInterval(() => {}, 1000);
`], { outputFile, timeoutMs: 300, okCodes: [6] }), /did not end within/);
      assert.deepEqual(JSON.parse(await readFile(outputFile, 'utf8')), { shutdown: 'saved' });
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
