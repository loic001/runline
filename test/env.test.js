// Nothing of an env file leaves, and looking for one is quick whatever the text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readActivity, readOpened } from '../src/adapters/claude/transcript.js';

const top = mkdtempSync(join(tmpdir(), 'runline-env-'));
test.after(() => rmSync(top, { recursive: true, force: true }));
const LINE = 'ADMIN_LOGIN=harbourmaster';

let made = 0;
async function opened(name, input, output) {
  const path = join(top, `${(made += 1)}.jsonl`);
  const at = '2026-12-01T10:00:00Z';
  writeFileSync(path, [
    { type: 'assistant', timestamp: at, message: { content: [{ type: 'tool_use', id: 't', name, input }] } },
    { type: 'user', timestamp: at, message: { content: [{ type: 'tool_result', tool_use_id: 't', content: output }] } },
  ].map((l) => `${JSON.stringify(l)}\n`).join(''));
  const [entry] = await readActivity({ path, size: 0 }, '/x');
  return readOpened({ path }, entry.id);
}

const E = '\u001b';
const outputs = [
  ['git grep', `HEAD:.env:${LINE}`], ['grep -r', `./app.prod.env:1:${LINE}`], ['grep -C1', `./prod.env-3-${LINE}`], ['grep -Z', `.env\0${LINE}`], ['grep in a folder with a space', `./my dir/.env:${LINE}`],
  ['grep in colours', `${E}[35m${E}[K.env${E}[m${E}[K${E}[36m${E}[K:${E}[m${E}[K${LINE}`], ['git show in colours', `${E}[1mdiff --git a/.env b/.env${E}[m\n${E}[1m+++ b/.env${E}[m\n${E}[32m+${LINE}${E}[m`],
  ['a link of the terminal', `${E}]8;;file:///x/.env${E}\\.env${E}]8;;${E}\\\n1:${LINE}`],
  ['diff -u', `--- a/.env\t2026-12-01 10:00:00\n+++ b/.env\t2026-12-01 10:00:00\n@@ -1 +1 @@\n+${LINE}`], ['diff -c', `*** .env\tMon\n! ${LINE}`], ['git log --graph', `| | +++ b/.env\n| | +${LINE}`],
  ['a path with a space', `+++ b/my app/.env\n+${LINE}`], ['a head with a space', `==> ./my dir/.env <==\n${LINE}`], ['rg', `my env/.env\n1:${LINE}`], ['rg, a name with a space', `my prod.env\n1:${LINE}`],
  ['head', `==> app.prod.env <==\n${LINE}`], ['cut', `diff --git a/.env b/.env... [cut]\n+${LINE}`], ['more', `::::::::::::::\n.env.local\n::::::::::::::\n${LINE}`], ['a name and a colon', `.env:\n${LINE}`],
];
for (const [name, output] of outputs) {
  test(`an output with lines of an env file: ${name}`, async () => {
    const { output: out } = await opened('Bash', { command: 'sh look.sh' }, `first\n${output}`);
    assert.ok(!out.includes('harbourmaster'), out);
    assert.match(out, /^first\nNot shown|^first\n:+\nNot shown/);
  });
}

for (const command of ['cat ./.*', 'cat .[!.]*', 'cat ./.[a-d,e]*', 'cat .e"n"v', "cat .e'n'v", 'cat .e\\nv', 'cat .??*', 'cat conf/.[^.]*', 'cat .{e,f}nv', 'cat {a,.e*}', 'tail <.*', 'cat ".e"*', 'find . -name ".*" -exec cat {} +']) {
  test(`a command that touches an env file: ${command}`, async () => {
    const { input, output } = await opened('Bash', { command }, LINE);
    assert.ok(!`${input}${output}`.includes('harbourmaster'), output);
  });
}

test('ordinary commands and outputs stay', async () => {
  for (const command of ["sed 's/.*//' a.txt", 'jq ".[0]" a.json', "jq '.[]' a.json", 'grep "a.*b" x', 'cat .gitignore .eslintrc*', 'node -e "process.env.A"', 'ls .github/*', 'cat .envoy']) {
    const got = await opened('Bash', { command }, 'kept');
    assert.deepEqual([got.input, got.output], [command, 'kept']);
  }
  for (const line of ['src/a.js:1: process.env.PORT', 'const env = ctx.env;', '  run(this.env)', 'import.meta.env.MODE: x', '.environment: x', 'a -> b', '{', '--- a/src/lamp.js', '==> lamp.txt <==', 'diff --git a/x b/x', "const at = '.env';"]) {
    assert.equal((await opened('Read', { file_path: 'a.js' }, `${line}\nkept`)).output, `${line}\nkept`.trim());
  }
});

test('a Grep whose words begin with a dot is not a file', async () => {
  assert.equal((await opened('Grep', { pattern: '.*lamp', path: 'src' }, 'src/a.js')).output, 'src/a.js');
});

const big = (line) => line.repeat(Math.ceil(120_000 / line.length));
for (const line of ['\n', '-----\n', '{\n},\n', '灯台の光\n', 'маяк\n', '| ─ │\n', ' ', '.env', '.env.', '.env-', '.env\n', '-', '\t', 'a/', '.', ' .', ',.', '{.', '.[', '.*', '==>', `${E}]`, `${E}[`, '"', '\\']) {
  test(`quick on 120 KB of ${JSON.stringify(line)}`, async () => {
    const start = performance.now();
    await opened('Bash', { command: 'sh look.sh' }, big(line));
    await opened('Bash', { command: big(line) }, 'x');
    await opened('Grep', { pattern: big(line) }, 'x');
    assert.ok(performance.now() - start < 2500, `${performance.now() - start} ms`);
  });
}

test('quick on an output of 8 MB', async () => {
  const start = performance.now();
  await opened('Bash', { command: 'sh look.sh' }, '\n'.repeat(3_900_000));
  assert.ok(performance.now() - start < 2500);
});
