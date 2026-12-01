// What the files of Claude Code must never make the page say, and what they must.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { claudeAdapter } from '../src/adapters/claude/index.js';
import { readSource } from '../src/adapter.js';
import { merge } from '../src/core/index.js';
import { NOW, workplace } from './places.js';

const { folder, ctx } = workplace(test);
const slug = (path) => path.replace(/[^A-Za-z0-9]/g, '-');
const time = (secondsAgo) => new Date(NOW - secondsAgo * 1000).toISOString();
const lines = (values) => values.map((v) => `${JSON.stringify(v)}\n`).join('');

let made = 0;
/** A folder of its own for each test, with a home of its own. */
function scene() {
  made += 1;
  const root = folder(`scene-${made}/root`);
  const home = folder(`scene-${made}/home`);
  const put = (path, text) => {
    const file = join(home, '.claude/projects', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    utimesSync(file, NOW / 1000, NOW / 1000);
    return file;
  };
  const here = { ...ctx(root), home };
  return {
    root, here, put,
    workflow(journal, agents = {}, end = null, { project = slug(root), session = 's' } = {}) {
      const at = `${project}/${session}/subagents/workflows/wf_x`;
      put(`${at}/journal.jsonl`, lines(journal));
      for (const [id, values] of Object.entries(agents)) put(`${at}/agent-${id}.jsonl`, lines(values));
      if (end) put(`${project}/${session}/workflows/wf_x.json`, JSON.stringify(end));
    },
    state: async (adapter = claudeAdapter(), now = NOW) => merge([await readSource(adapter, { ...here, now: () => now })], { now }),
  };
}
const started = (id, label, phase) => ({ type: 'started', key: `k-${id}`, agentId: id, label, phase });
const result = (id, value) => ({ type: 'result', key: `k-${id}`, agentId: id, result: value });
const user = (ago, text, cwd) => ({ type: 'user', cwd, timestamp: time(ago), message: { content: text } });
const tool = (ago, name, input, id = `t${ago}`) => ({ type: 'assistant', timestamp: time(ago), message: { content: [{ type: 'tool_use', id, name, input }] } });
const says = (ago, text) => ({ type: 'assistant', timestamp: time(ago), message: { content: [{ type: 'text', text }] } });
const output = (ago) => ({ type: 'attachment', timestamp: time(ago), attachment: { type: 'structured_output' } });
const whole = (cwd, from = 900, to = 600) => [user(from, 'Do it', cwd), tool(to + 1, 'StructuredOutput', {}), output(to)];

const END = { workflowName: 'lamp', startTime: NOW - 1000_000, durationMs: 400_000, phases: [{ title: 'Build' }], workflowProgress: [] };

test('a loop of build and review does not finish Build while reviews go on', async () => {
  const s = scene();
  s.workflow([started('a', 'build 1', 'Build'), result('a', { status: 'done' }), started('b', 'review 1', 'Review')],
    { a: whole(s.root), b: [user(60, 'Review', s.root)] });
  const [run] = (await s.state()).runs;
  assert.deepEqual(run.phases.map((p) => [p.title, p.state]), [['Build', 'idle'], ['Review', 'active']]);
});

test('a killed run says so and finishes no phase; a completed one does', async () => {
  for (const [status, phase] of [['killed', 'idle'], ['failed', 'idle'], ['completed', 'done']]) {
    const s = scene();
    s.workflow([started('a', 'build 1', 'Build'), result('a', { status: 'done' })], { a: whole(s.root) }, { ...END, status });
    const state = await s.state();
    assert.deepEqual([state.agents[0].state, state.runs[0].outcome, state.runs[0].phases[0].state], ['done', status, phase]);
  }
});

test('work after a recorded result takes the result away', async () => {
  for (const status of ['done', 'partial', 'blocked']) {
    const s = scene();
    s.workflow([started('a', 'build', 'Build'), result('a', { status })],
      { a: [...whole(s.root), user(40, 'tests fail, do it again', s.root), tool(20, 'Bash', { command: 'npm test' })] });
    const state = await s.state();
    assert.deepEqual([state.attempts[0].state, state.attempts[0].reason], ['running', 'recent-sign'], status);
    assert.deepEqual(state.needs, []);
  }
});

test('work just after a result, or a transcript without any result, is never done', async () => {
  for (const tail of [[output(40), tool(30, 'Bash', { command: 'npm test' })], [tool(30, 'Bash', { command: 'npm test' })]]) {
    const s = scene();
    s.workflow([started('a', 'build', 'Build'), result('a', { status: 'done' })], { a: [user(900, 'Do it', s.root), ...tail] });
    const [t] = (await s.state()).attempts;
    assert.deepEqual([t.state, t.reason], ['unknown', 'no-proof']);
  }
});

test('work after a result, then a stop, is cut', async () => {
  const s = scene();
  s.workflow([started('a', 'build', 'Build'), result('a', { status: 'done' })],
    { a: [...whole(s.root), user(400, 'again', s.root), { ...says(300, 'No room left'), isApiErrorMessage: true }] });
  const [t] = (await s.state()).attempts;
  assert.deepEqual([t.state, t.reason, t.cause], ['cut', 'stopped', 'No room left']);
});

test('a result whose transcript is gone is the word of the journal', async () => {
  const s = scene();
  s.workflow([started('a', 'build', 'Build'), result('a', { status: 'done' })]);
  assert.equal((await s.state()).attempts[0].state, 'done');
});

test('an unreadable transcript of another project changes nothing here, and no path is told', async () => {
  const s = scene();
  s.workflow([started('a', 'build', 'Build'), result('a', { status: 'done' })], { a: whole(s.root) });
  const other = s.put('elsewhere/s9/subagents/agent-x.jsonl', '{}\n');
  chmodSync(other, 0);
  const state = await s.state();
  assert.deepEqual([state.sources[0].status, state.sources[0].skipped, state.attempts[0].state], ['ok', 0, 'done']);
});

test('an unreadable transcript here takes the green from its own attempt only', async () => {
  const s = scene();
  s.workflow([started('a', 'one', 'Build'), result('a', { status: 'done' }), started('b', 'two', 'Build'), result('b', { status: 'done' })], { a: whole(s.root), b: whole(s.root) });
  chmodSync(join(s.here.home, '.claude/projects', slug(s.root), 's/subagents/workflows/wf_x/agent-b.jsonl'), 0);
  const state = await s.state();
  assert.deepEqual(state.agents.map((a) => a.state).sort(), ['done', 'unknown']);
  assert.deepEqual([state.sources[0].status, state.sources[0].skipped], ['ok', 1]);
});

test('an unreadable journal or session here is counted', async () => {
  const s = scene();
  s.workflow([started('a', 'one', 'Build')], { a: [user(30, 'Go', s.root)] });
  chmodSync(join(s.here.home, '.claude/projects', slug(s.root), 's/subagents/workflows/wf_x/journal.jsonl'), 0);
  const one = await s.state();
  assert.deepEqual([one.sources[0].status, one.sources[0].skipped, one.agents.map((a) => a.state)], ['ok', 1, ['unknown']]);
  const shut = s.put(`${slug(s.root)}/shut/subagents/agent-z.jsonl`, '{}\n');
  chmodSync(dirname(shut), 0);
  try {
    const two = await s.state();
    assert.deepEqual([two.sources[0].status, two.sources[0].skipped], ['ok', 2]);
  } finally {
    chmodSync(dirname(shut), 0o755);
  }
});

test('an error tells its code, never a path', async () => {
  const failing = { id: 'acme', label: 'Acme', detect: () => true, read: async () => { throw Object.assign(new Error("EACCES: permission denied, open '/invented/place'"), { code: 'EACCES', syscall: 'open' }); } };
  const { source } = await readSource(failing, ctx('/'));
  assert.deepEqual([source.status, source.error], ['error', 'a file cannot be read (EACCES)']);
});

test('a folder whose name Claude writes the same way is another folder', async () => {
  const s = scene();
  const twin = join(dirname(s.root), 'ro-ot');
  const mine = join(dirname(s.root), 'ro/ot');
  mkdirSync(mine, { recursive: true });
  s.put(`${slug(twin)}/s1/subagents/agent-t.jsonl`, lines([user(60, 'Of the twin', twin)]));
  const state = async () => merge([await readSource(claudeAdapter(), { ...s.here, root: mine })], { now: NOW });
  assert.deepEqual((await state()).attempts, []);
  s.put(`${slug(twin)}/s1/subagents/agent-m.jsonl`, lines([user(60, 'Of this one', mine)]));
  assert.deepEqual((await state()).attempts.map((t) => t.asked), ['Of this one']);
});

test('a run with an agent of another folder is never all done here', async () => {
  const s = scene();
  s.workflow([started('a', 'one', 'Build'), result('a', { status: 'done' }), started('b', 'two', 'Build'), result('b', { status: 'done' })],
    { a: whole(s.root), b: whole('/invented/other') }, { ...END, status: 'completed' });
  const state = await s.state();
  assert.deepEqual([state.agents.map((a) => a.label), state.runs[0].outcome, state.runs[0].phases[0].state], [['one'], null, 'idle']);
});

test('a result keeps what is missing, its concerns, checks, commit and findings', async () => {
  const s = scene();
  s.workflow([
    started('a', 'one', 'Build'), result('a', { status: 'partial', summary: 'Half.', missing: 'The lamp\nAPI_TOKEN=canary', concerns: 'None.', verification: 'npm test', commit: 'abc1234', other: 'x' }),
    started('b', 'review', 'Check'), result('b', { findings: [{ severity: 'critical', file: 'src/lamp.js', issue: 'It burns.\nBadly.', fix: 'Cool it.' }, { severity: 'minor', file: '', issue: 'Name' }] }),
    started('c', 'empty', 'Check'), result('c', { findings: [] }),
  ], { a: whole(s.root), b: whole(s.root), c: whole(s.root) });
  const state = await s.state();
  const of = (label) => state.attempts.find((t) => t.agentId === state.agents.find((a) => a.label === label).id).evidence[0];
  assert.deepEqual(of('one').sections, [{ title: 'Missing', text: 'The lamp\nAPI_TOKEN=[hidden]' }, { title: 'Checks', text: 'npm test' }, { title: 'Commit', text: 'abc1234' }]);
  assert.deepEqual([of('one').summary, of('one').note], ['Half.', null]);
  assert.deepEqual(of('review').sections, [{ title: 'Findings', text: 'critical, src/lamp.js: It burns.\nminor: Name' }]);
  assert.equal(of('review').note, '2 findings, 1 to fix');
  assert.equal(of('empty').note, 'no findings');
});

test('what waits for a person is the question itself', async () => {
  const needs = async (value) => {
    const s = scene();
    s.workflow([started('a', 'scanner', 'Build'), result('a', value)], { a: whole(s.root) });
    return (await s.state()).needs.map((n) => [n.title, n.detail]);
  };
  assert.deepEqual(await needs({ status: 'partial', summary: 'Built.', questions: ['Red or green?', 'How long?'] }), [['Red or green?', 'Built.'], ['How long?', 'Built.']]);
  assert.deepEqual(await needs({ status: 'done', questions: 'Two things.\n1. Red or green?\n- How long?' }), [['Red or green?', null], ['How long?', null]]);
  assert.deepEqual(await needs({ status: 'done', questions: 'None.' }), []);
  assert.deepEqual(await needs({ status: 'blocked', summary: 'Built.', missing: '1. The key of the lamp\nand more' }), [['The key of the lamp', 'and more\nBuilt.']]);
  assert.deepEqual(await needs({ status: 'blocked', concerns: 'No light' }), [['No light', null]]);
  assert.deepEqual(await needs({ status: 'blocked' }), [['scanner is blocked', null]]);
  assert.deepEqual(await needs({ status: 'partial', missing: 'Half' }), []);
});

test('the log says something without descriptions, and never arguments', async () => {
  const s = scene();
  const commands = [
    `cd ${s.root} && npm test -- canary`, 'export A=canary; git -C /x commit -m "canary"', 'node --test test/a.test.js', "cat > src/lamp.js <<'E'\nrm canary\nE",
    'for f in a b; do sed -n 1,5p src/deep/page.css; done', 'S=/tmp/canary\nnpm run build', 'npm run canary', 'cat /etc/canary.json', 'cat ../canary.md', 'grep -rn canary src/lamp.js',
    'cat .env.local', 'echo canary', 'git canary', 'python3 -c "import canary.py"', 'curl https://canary.test/a.js', 'npx eslint src/lamp.js',
    'while true; do sleep 1; done | tail', 'T=$(mktemp -d); npm test', `cd /a && export A=canary\nT=$(mktemp -d); node src/x.mjs`, 'S="$(date)" npm test', 'cat src/lamp.js; git commit -m canary', 'if [ -f canary ]; then make build; fi',
    'case $A in canary) npm test;; esac', 'sed -n 1p src/lamp.js; node src/x.mjs', './canary.sh; cat src/lamp.js', 'done', 'until npm test; do sleep 1; done',
  ];
  s.workflow([started('a', 'one', 'Build')], { a: [user(900, 'Go', s.root), says(800, 'I check the lamp. API_TOKEN=canary\ncanary below'), ...commands.map((command, i) => tool(700 - i, 'Bash', { command })), says(20, '\n**Now** the tests\nmore'), tool(10, 'Bash', { command: 'npm test' })] });
  const adapter = claudeAdapter();
  const [t] = (await s.state(adapter)).attempts;
  const list = await adapter.activity(s.here, t.id);
  assert.deepEqual(list.map((e) => e.title), [
    'I check the lamp. API_TOKEN=[hidden]', 'npm test', 'git commit', 'node --test a.test.js', 'cat lamp.js', 'sed page.css', 'npm run build', 'npm run', 'cat', 'cat', 'grep lamp.js',
    'cat', null, 'git', 'python3', 'curl', 'npx eslint lamp.js',
    'tail', 'npm test', 'node', 'npm test', 'git commit', 'make build', 'npm test', 'node x.mjs', null, null, 'npm test', '**Now** the tests', 'npm test',
  ]);
  assert.equal(t.doing, '**Now** the tests\nnpm test');
  assert.ok(!JSON.stringify(list).includes('canary'));
});

test('a file that goes away while it is read is not an error', async () => {
  const s = scene();
  s.workflow([started('a', 'one', 'Build')], { a: [user(30, 'Go', s.root)] });
  rmSync(join(s.here.home, '.claude/projects', slug(s.root), 's/subagents/workflows/wf_x/agent-a.jsonl'));
  assert.equal((await s.state()).sources[0].status, 'ok');
});

test('nothing of an env file leaves, in or out', async () => {
  const s = scene();
  const calls = [
    ['Write', { file_path: '/x/.env', content: 'MAILBOX=canary' }, 'ok'],
    ['Edit', { file_path: '/x/prod.env', old_string: 'MAILBOX=canary', new_string: 'b' }, 'canary'],
    ['Read', { file_path: '/x/prod.env' }, 'MAILBOX=canary'], ['Read', { file_path: '/x/app.env.local' }, 'MAILBOX=canary'],
    ...['git show HEAD:.env', 'cat {.env,.env.local}', 'for f in .en*; do cat $f; done', 'cat .e?v', 'cat .*', 'x|.env', 'curl -d @.env x', 'cat prod.env', "cat > .env <<'E'\nMAILBOX=canary\nE", 'cat .envrc']
      .map((command) => ['Bash', { command }, 'MAILBOX=canary']),
    ['Bash', { command: 'tail -n 9 -- $(ls)' }, 'fine\n==> ./.env <==\nMAILBOX=canary'], ['Bash', { command: 'rg MAIL' }, 'src/a.js\n1:b\n\n./prod.env\n3:MAILBOX=canary'],
    ['Grep', { pattern: 'x' }, 'a/prod.env:3:MAILBOX=canary\nprocess.env.PORT: 1'],
    ['Bash', { command: 'grep -rn process.env.PORT src' }, 'src/a.js:1:shown'], ['Write', { file_path: 'a.md', content: 'shown, never open .env' }, 'ok'],
  ];
  s.workflow([started('a', 'one', 'Build')], { a: [user(900, 'Go', s.root), ...calls.flatMap(([name, input, out], i) => [
    tool(800 - i * 2, name, input, `c${i}`), { type: 'user', timestamp: time(799 - i * 2), message: { content: [{ type: 'tool_result', tool_use_id: `c${i}`, content: out }] } },
  ])] });
  const adapter = claudeAdapter();
  const [t] = (await s.state(adapter)).attempts;
  const list = await adapter.activity(s.here, t.id);
  const opened = [];
  for (const e of list) opened.push(await adapter.entry(s.here, t.id, e.id));
  for (const [i, o] of opened.entries()) assert.ok(!JSON.stringify(o).includes('canary'), `${JSON.stringify(calls[i])} ${JSON.stringify(o)}`);
  assert.match(opened[0].input, /\/x\/\.env/);
  assert.match(opened.at(-5).output, /^fine\n/);
  assert.match(opened.at(-3).output, /process\.env\.PORT: 1/);
  assert.match(opened.at(-2).output, /shown/);
  assert.match(opened.at(-1).input, /shown/);
});

test('nobody is at work under a run that ended', async () => {
  for (const [status, words] of [['completed', 'the run ended without its result'], ['killed', 'the run was killed'], ['failed', 'the run was failed']]) {
    const s = scene();
    s.workflow([started('a', 'build', 'Build')], { a: [user(900, 'Go', s.root), tool(30, 'Bash', { command: 'npm test' })] }, { ...END, durationMs: 980_000, status });
    const [t] = (await s.state()).attempts;
    assert.deepEqual([t.state, t.cause, t.endedAt], ['cut', words, NOW - 20_000], status);
  }
});

test('an agent of a completed run that ended on a result the journal does not hold is only ended', async () => {
  const s = scene();
  s.workflow([started('a', 'build', 'Build')], { a: whole(s.root) }, { ...END, status: 'completed' });
  const [t] = (await s.state()).attempts;
  assert.deepEqual([t.state, t.reason], ['unknown', 'no-outcome']);
});

test('under a run that ended, a journal that cannot be read in full says nothing of an end', async () => {
  const s = scene();
  s.workflow([started('a', 'build', 'Build'), { type: 'odd' }], { a: [user(900, 'Go', s.root), tool(30, 'Bash', {})] }, { ...END, durationMs: 980_000, status: 'completed' });
  const [t] = (await s.state()).attempts;
  assert.deepEqual([t.state, t.reason], ['unknown', 'unread-evidence']);
});

test('a try that was started again before the run ended keeps its own end', async () => {
  const s = scene();
  s.workflow([started('a', 'build', 'Build'), { ...started('b', 'build', 'Build'), key: 'k-a' }, { ...result('b', { status: 'done' }), key: 'k-a' }],
    { a: [user(900, 'Go', s.root), tool(880, 'Bash', {})], b: whole(s.root, 800) }, { ...END, durationMs: 980_000, status: 'killed' });
  assert.deepEqual((await s.state()).attempts.map((t) => [t.state, t.reason]), [['cut', 'restarted'], ['done', 'result']]);
});

// Where an agent works. All are started in another folder, or here.
const away = '/invented/other';
const elsewhere = (s, id, values, project = slug(away)) => s.put(`${project}/s7/subagents/agent-${id}.jsonl`, lines(values));
const labels = async (s) => (await s.state()).attempts.map((t) => t.asked).sort();

test('an agent started elsewhere that works here is shown here', async () => {
  const s = scene();
  elsewhere(s, 'a', [user(60, 'writes', away), tool(50, 'Edit', { file_path: join(s.root, 'lamp.js') })]);
  elsewhere(s, 'b', [user(60, 'goes', away), tool(50, 'Bash', { command: `cd "${s.root}" && npm test` })]);
  elsewhere(s, 'c', [user(60, 'moves', away), { ...says(50, 'x'), cwd: s.root }, { ...tool(40, 'Bash', { command: 'ls' }), cwd: s.root }]);
  elsewhere(s, 'd', [user(60, 'reads', away), tool(50, 'Read', { file_path: join(s.root, 'lamp.js') })]);
  elsewhere(s, 'e', [user(60, 'git', away), tool(50, 'Bash', { command: `git -C ${s.root} status` })]);
  elsewhere(s, 'f', [user(60, 'looks once', away), tool(50, 'Read', { file_path: join(s.root, 'lamp.js') }), tool(40, 'Edit', { file_path: `${away}/pier.js` })]);
  elsewhere(s, 'g', [user(60, 'stays', away), tool(50, 'Read', { file_path: `${s.root}-twin/lamp.js` })]);
  assert.deepEqual(await labels(s), ['git', 'goes', 'moves', 'reads', 'writes']);
});

test('an agent started here that works elsewhere is not shown here', async () => {
  const s = scene();
  const here = (id, values) => elsewhere(s, id, values, slug(s.root));
  here('a', [user(60, 'away', s.root), tool(50, 'Write', { file_path: `${away}/pier.js` })]);
  here('b', [user(60, 'notes', s.root), tool(50, 'Write', { file_path: '/tmp/notes.md' })]);
  here('c', [user(60, 'silent', s.root)]);
  here('d', [user(60, 'both', s.root), tool(50, 'Write', { file_path: `${away}/pier.js` }), tool(40, 'Write', { file_path: join(s.root, 'lamp.js') })]);
  here('e', [user(60, 'looks', s.root), tool(50, 'Read', { file_path: `${away}/pier.js` })]);
  assert.deepEqual(await labels(s), ['both', 'looks', 'notes', 'silent']);
});

test('where an agent works is found in the last part of a long transcript, and its files are named from there', async () => {
  const s = scene();
  const noise = Array.from({ length: 300 }, (_, i) => ({ type: 'user', timestamp: time(500 - i), message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'y'.repeat(4000) }] } }));
  elsewhere(s, 'a', [user(900, 'late', away), ...noise, tool(50, 'Edit', { file_path: join(s.root, 'src/lamp.js') })]);
  const [t] = (await s.state()).attempts;
  assert.deepEqual([t.asked, t.files], ['late', ['src/lamp.js']]);
});
