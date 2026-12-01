import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeAdapter } from '../src/adapters/claude/index.js';
import { merge } from '../src/core/index.js';
import { testAdapter } from '../src/testing.js';
import { fixtures, NOW, touch, workplace } from './places.js';

const { folder, ctx, emptyRoot, home } = workplace(test);
const root = folder('root');
const brokenRoot = folder('broken');
const projects = folder('home/.claude/projects');
const slug = (path) => path.replace(/[^A-Za-z0-9]/g, '-');
for (const [from, to, path] of [['PROJECT', slug(root), root], ['OTHER', 'other-project', root], ['BROKEN', slug(brokenRoot), brokenRoot]]) {
  const target = join(projects, to);
  cpSync(join(fixtures, 'claude/2026-12/projects', from), target, { recursive: true });
  for (const e of readdirSync(target, { withFileTypes: true, recursive: true })) {
    const name = join(e.parentPath, e.name);
    if (e.isFile()) writeFileSync(name, readFileSync(name, 'utf8').replaceAll('/invented/root', path));
  }
}
touch(projects, NOW);

const CANARIES = ['result', 'prompt', 'thought', 'command', 'output', 'file', 'failure', 'env-file', 'message', 'blob'].map((w) => `canary-in-${/^[aeiou]/.test(w) ? 'an' : 'a'}-${w}`);
testAdapter(test, claudeAdapter(), { root, emptyRoot, home, brokenRoot, forbidden: [...CANARIES, root, 'agent-a1'] });

const adapter = claudeAdapter();
const state = async (where = root, now = NOW) => merge([await adapter.read(ctx(where))], { now });
const board = await state();
const told = (label, s = board) => s.attempts.filter((t) => s.agents.find((a) => a.id === t.agentId).label === label);
const summary = (label, s) => told(label, s).map((t) => [t.state, t.reason, t.cause]);
const at = (time) => Date.parse(`2027-01-15T${time}Z`);

test('a result that says done is done', () => {
  assert.deepEqual(summary('draft'), [['done', 'result', null]]);
  const [t] = told('draft');
  assert.deepEqual([t.startedAt, t.endedAt, t.lastSignAt], [at('07:00:00'), at('07:05:00'), at('07:05:01')]);
  assert.equal(t.evidence[0].summary, 'Drafted. API_TOKEN=[hidden]');
  assert.equal(t.asked, 'Draft the tables.\nPASSWORD=[hidden]');
  assert.deepEqual(t.files, ['src/tables.js']);
});

test('the same key is a new try of the same agent, a failure is a cut with its cause', () => {
  assert.deepEqual(summary('chart'), [['cut', 'stopped', 'Limit of the day reached'], ['running', 'recent-sign', null]]);
  assert.equal(told('chart')[1].doing, 'Draw the curve');
  assert.equal(board.agents.filter((a) => a.label === 'chart').length, 1);
});

test('a result that does not say done is never done', () => {
  for (const label of ['review', 'odd', 'words']) assert.deepEqual(summary(label), [['unknown', 'no-outcome', null]], label);
  assert.equal(told('words')[0].evidence[0].summary, 'Plain words.');
  assert.deepEqual(summary('lost'), [['unknown', 'no-sign', null]]);
});

test('a blocked result waits for a person', () => {
  assert.deepEqual(summary('map'), [['blocked', 'result', null]]);
  assert.deepEqual(board.needs.map((n) => [n.title, n.detail, n.agentId]), [['map is blocked', 'Which icons?', told('map')[0].agentId]]);
});

test('title and phases come from the script while the run goes on', () => {
  const run = board.runs.find((r) => r.title === 'harbour-guide');
  assert.deepEqual(run.phases.map((p) => [p.title, p.state]), [['Draft', 'idle'], ['Build', 'active'], ['Release', 'todo']]);
  assert.equal(run.endedAt, null);
});

test('a killed run cuts those it left at work, and tells the causes it knows', () => {
  const run = board.runs.find((r) => r.title === 'ferry-times');
  assert.equal(run.endedAt, 1799992800000 + 1200000);
  assert.deepEqual([run.phases.map((p) => p.title), run.outcome], [['Draft', 'Check'], 'killed']);
  assert.deepEqual(summary('import'), [['done', 'result', null]]);
  assert.deepEqual(summary('holidays'), [['cut', 'stopped', 'the run was killed']]);
  assert.deepEqual(summary('stops'), [['cut', 'stopped', 'No room left']]);
});

test('agents of a session: ended without an outcome, interrupted, at work again', () => {
  assert.deepEqual(summary('find piers'), [['unknown', 'no-outcome', null]]);
  assert.deepEqual(summary('paint piers'), [['cut', 'stopped', 'interrupted by the user']]);
  assert.deepEqual(summary('count piers'), [['running', 'recent-sign', null]]);
});

test('work in this folder by a session of another folder is shown, its neighbours are not', () => {
  assert.equal(told('from elsewhere').length, 1);
  assert.ok(!board.agents.some((a) => a.label === 'not here'));
});

test('silence is never an end', async () => {
  const later = await state(root, NOW + 20 * 60_000);
  assert.deepEqual(summary('count piers', later), [['quiet', 'no-recent-sign', null]]);
});

test('old runs are left out', async () => {
  const s = await claudeAdapter().read({ ...ctx(root), now: () => NOW + 8 * 24 * 3600_000 });
  assert.equal(s.agents.length, 0);
});

test('a journal that cannot be read whole takes the green away', async () => {
  const s = await state(brokenRoot);
  assert.deepEqual(summary('one', s), [['unknown', 'unread-evidence', null]]);
  assert.deepEqual(summary('two', s), [['unknown', 'unread-evidence', null]]);
  assert.deepEqual(summary('three', s), [['done', 'result', null]], 'a line being written is not a fault');
  assert.equal(s.sources[0].skipped, 4);
});

const activityOf = async (label) => {
  await adapter.read(ctx(root)); // the last read says which attempts there are
  const [{ id }] = told(label);
  return { id, list: await adapter.activity(ctx(root), id) };
};

test('activity: time, tool, description, duration and success', async () => {
  const { list } = await activityOf('draft');
  assert.deepEqual(list.map((e) => [e.tool, e.title, e.durationMs, e.ok]), [
    ['Bash', 'List the sample tables', 3000, true], ['Write', 'src/tables.js', 1000, true], ['Bash', 'Run the tests', 30_000, false],
    ['Read', '.env.local', 1000, true], ['Bash', 'Look', 1000, true], [null, 'I read the tables.', null, null], ['StructuredOutput', null, 0, true],
  ]);
  assert.equal(list[0].at, at('07:00:06'));
  const { list: [open] } = await activityOf('from elsewhere');
  assert.deepEqual([open.durationMs, open.ok], [null, null]);
});

test('an entry opens its input and output, without secrets', async () => {
  const { id, list } = await activityOf('draft');
  const open = (i) => adapter.entry(ctx(root), id, list[i].id);
  assert.deepEqual(await open(0), { input: 'echo canary-in-a-command; export API_TOKEN=[hidden]', output: 'canary-in-an-output\nDB_PASSWORD=[hidden]' });
  assert.equal((await open(2)).output, 'canary-in-a-failure');
  assert.equal((await open(5)).output, 'I read the tables.\ncanary-in-a-message');
  for (const i of [3, 4]) assert.equal((await open(i)).output, 'Not shown: it touches an env file.');
});

test('without a description, the programs or the host, and nothing more of the command', async () => {
  const path = join(projects, slug(root), 'session-2/subagents/agent-plain.jsonl');
  const calls = [
    ['Bash', { command: 'cd /invented && API_TOKEN=canary node --test "a b"; git log | head -3' }], ['Bash', { command: 'canaryLongSecretWord1234' }],
    ['Bash', { command: "cat <<'E'\ncanary; rm x\nE" }], ['Bash', { command: 'node -e "canary; more && zip"' }], ['WebFetch', { url: 'https://docs.example.test/a?key=canary', prompt: 'canary' }], ['Other', { a: 'canary' }],
  ];
  writeFileSync(path, calls.map(([name, input], i) => `${JSON.stringify({ type: 'assistant', cwd: root, timestamp: '2027-01-15T07:00:00Z', message: { content: [{ type: 'tool_use', id: `c${i}`, name, input }] } })}\n`).join(''));
  utimesSync(path, NOW / 1000, NOW / 1000);
  const s = await state();
  const t = s.attempts.find((x) => x.doing === 'Other');
  assert.deepEqual((await adapter.activity(ctx(root), t.id)).map((e) => e.title), ['node --test', null, 'cat', 'node', 'docs.example.test', null]);
});

test('a transcript much larger than what is read', async () => {
  const path = join(projects, slug(root), 'session-2/subagents/agent-big.jsonl');
  const line = (i) => `${JSON.stringify({ type: 'assistant', cwd: root, timestamp: new Date(at('06:00:00') + i * 100).toISOString(), message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command: 'x'.repeat(2000), description: `step ${i}` } }] } })}\n`;
  writeFileSync(path, `${JSON.stringify({ type: 'user', cwd: root, timestamp: '2027-01-15T06:00:00Z', message: { content: 'Long work' } })}\n`);
  for (let i = 0; i < 30; i += 1) appendFileSync(path, Array.from({ length: 1000 }, (_, k) => line(i * 1000 + k)).join(''));
  writeFileSync(path.replace('.jsonl', '.meta.json'), '{"description":"long"}');
  utimesSync(path, NOW / 1000, NOW / 1000);
  const before = process.memoryUsage().rss;
  const start = performance.now();
  const s = await state();
  const [t] = told('long', s);
  assert.equal(t.doing, 'step 29999');
  assert.equal(t.startedAt, at('06:00:00'));
  assert.ok(performance.now() - start < 1500);
  const list = await adapter.activity(ctx(root), t.id);
  assert.equal(list.at(-1).title, 'step 29999');
  assert.equal(list.length, 300);
  assert.ok((await adapter.entry(ctx(root), t.id, list[0].id)).input.startsWith('xxx'));
  assert.ok(process.memoryUsage().rss - before < 200 * 1024 * 1024);
});

test('a file is read again only when it changed', async () => {
  const a = claudeAdapter();
  await a.read(ctx(root));
  const start = performance.now();
  await a.read(ctx(root));
  assert.ok(performance.now() - start < 300);
  const path = join(projects, slug(root), 'session-1/subagents/workflows/wf_one/agent-a3.jsonl');
  appendFileSync(path, `${JSON.stringify({ type: 'assistant', timestamp: '2027-01-15T07:59:30Z', message: { content: [{ type: 'tool_use', id: 'n', name: 'Bash', input: { command: 'x', description: 'Next' } }] } })}\n`);
  utimesSync(path, NOW / 1000, NOW / 1000);
  const s = merge([await a.read(ctx(root))], { now: NOW });
  assert.equal(told('chart', s)[1].doing, 'Next');
});

test('a resumed run is not over, whatever its old file says', async () => {
  const path = join(projects, slug(root), 'session-1/subagents/workflows/wf_two/journal.jsonl');
  appendFileSync(path, '{"type":"started","key":"v2:k2","agentId":"b4","label":"holidays","phase":"Draft"}\n');
  const b4 = path.replace('journal', 'agent-b4');
  writeFileSync(b4, `${JSON.stringify({ type: 'user', timestamp: '2027-01-15T07:57:00Z', message: { content: 'Again' } })}\n`);
  for (const p of [path, b4]) utimesSync(p, NOW / 1000, NOW / 1000);
  const s = await state();
  assert.equal(s.runs.find((r) => r.title === 'ferry-times').endedAt, null);
  assert.deepEqual(summary('holidays', s), [['cut', 'restarted', null], ['running', 'recent-sign', null]]);
});

test('a home without Claude is absent', async () => {
  assert.equal(await claudeAdapter().detect({ ...ctx(root), home: folder('nobody') }), false);
});

const transcript = (name, values) => {
  const path = join(projects, slug(root), `session-2/subagents/agent-${name}.jsonl`);
  writeFileSync(path, values.map((v) => `${JSON.stringify({ cwd: root, ...v })}\n`).join(''));
  writeFileSync(path.replace('.jsonl', '.meta.json'), JSON.stringify({ description: name }));
  for (const p of [path, path.replace('.jsonl', '.meta.json')]) utimesSync(p, NOW / 1000, NOW / 1000);
};

test('an agent asked something more has not ended', async () => {
  transcript('asked-again', [
    { type: 'user', timestamp: '2027-01-15T07:50:00Z', message: { content: 'One' } },
    { type: 'assistant', timestamp: '2027-01-15T07:57:59Z', message: { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' } },
    { type: 'user', timestamp: '2027-01-15T07:58:00Z', message: { content: 'And two' } },
  ]);
  assert.deepEqual(summary('asked-again', await state()), [['running', 'recent-sign', null]]);
});

test('lines of an env file found by a search are not shown', async () => {
  transcript('searcher', [
    { type: 'user', timestamp: '2027-01-15T07:50:00Z', message: { content: 'Search' } },
    { type: 'assistant', timestamp: '2027-01-15T07:51:00Z', message: { content: [{ type: 'tool_use', id: 's1', name: 'Grep', input: { pattern: 'PORT' } }] } },
    { type: 'user', timestamp: '2027-01-15T07:51:01Z', message: { content: [{ type: 'tool_result', tool_use_id: 's1', content: 'a/.env.local:3:PORT=canary\n.env-2-PORT=canary\na/b.js:1:PORT' }] } },
  ]);
  const s = await state();
  const [{ id }] = told('searcher', s);
  const [entry] = await adapter.activity(ctx(root), id);
  const hidden = 'Not shown: a line of an env file.';
  assert.equal((await adapter.entry(ctx(root), id, entry.id)).output, [hidden, hidden, 'a/b.js:1:PORT'].join('\n'));
});
