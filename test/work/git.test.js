import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { git } from '../../src/work/git.js';

test('a git that exits before it reads its input gives its exit code, and the process stays up', async () => {
  const input = 'x'.repeat(8 * 1024 * 1024);
  for (let i = 0; i < 5; i += 1) {
    const got = await git(tmpdir(), ['no-such-command'], { input });
    assert.notEqual(got.code, 0);
    assert.match(got.err, /not a git command/);
  }
});

test('input that git reads still reaches it', async () => {
  const got = await git(tmpdir(), ['hash-object', '--stdin'], { input: 'hello\n' });
  assert.deepEqual([got.code, got.out.trim()], [0, 'ce013625030ba8dba906f756967f9e9ca394464a']);
});
