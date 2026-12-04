// The runner table (runline-runners, group 2): the argument list of each row, and the readers
// of each runner's output. Pure. Invented project atlas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DEFAULT_RUNNER, RUNNERS, RUNNER_NAMES, argvOf, placeableRunners, readLine } from '../../src/work/core/runners.js';
import { AGENT_COMMAND_DEFAULT, readWork } from '../../src/work/core/work-file.js';
import { specOf } from '../../src/work/core/attempts.js';

const agent = (runner, more = {}) => ({ name: 'careful', runner, model: null, effort: null, command: null, ...more });

test('2.1: each row with a model and an effort gives its whole line, no shell, {text} left for the machine', () => {
  assert.deepEqual(argvOf(agent('claude', { model: 'opus', effort: 'high' })),
    ['claude', '-p', '{text}', '--model', 'opus', '--effort', 'high', '--output-format', 'stream-json', '--verbose']);
  assert.deepEqual(argvOf(agent('codex', { model: 'gpt-5-codex', effort: 'low' })),
    ['codex', 'exec', '--json', '--model', 'gpt-5-codex', '-c', 'model_reasoning_effort=low', '{text}']);
  assert.deepEqual(argvOf(agent('opencode', { model: 'anthropic/sonnet' })), ['opencode', 'run', '--model', 'anthropic/sonnet', '{text}']);
});

test('2.1: without a model or an effort, the part is left out with its flag', () => {
  assert.deepEqual(argvOf(agent('claude')), ['claude', '-p', '{text}', '--output-format', 'stream-json', '--verbose']);
  assert.deepEqual(argvOf(agent('claude', { model: 'opus' })), ['claude', '-p', '{text}', '--model', 'opus', '--output-format', 'stream-json', '--verbose']);
  assert.deepEqual(argvOf(agent('claude', { effort: 'max' })), ['claude', '-p', '{text}', '--effort', 'max', '--output-format', 'stream-json', '--verbose']);
  assert.deepEqual(argvOf(agent('codex')), ['codex', 'exec', '--json', '{text}']);
  assert.deepEqual(argvOf(agent('codex', { effort: 'medium' })), ['codex', 'exec', '--json', '-c', 'model_reasoning_effort=medium', '{text}']);
  assert.deepEqual(argvOf(agent('opencode')), ['opencode', 'run', '{text}']);
});

test('2.1: an agent with its own command keeps it, {model} and {effort} filled, {file} and {text} left; a script runs its command', () => {
  assert.deepEqual(argvOf(agent('claude', { command: 'node agent.mjs {file}' })), ['node', 'agent.mjs', '{file}']);
  assert.deepEqual(argvOf(agent('claude', { command: 'claude -p {text} --model {model}', model: 'sonnet' })), ['claude', '-p', '{text}', '--model', 'sonnet']);
  assert.deepEqual(argvOf(agent('script', { name: 'codegen', command: 'npm  run db:generate' })), ['npm', 'run', 'db:generate']);
});

test('2.1: the five-line file runs the default line it ran before, now read from the table', () => {
  assert.equal(argvOf(agent(DEFAULT_RUNNER)).join(' '), AGENT_COMMAND_DEFAULT);
  assert.equal(AGENT_COMMAND_DEFAULT, 'claude -p {text} --output-format stream-json --verbose');
});

test('2.1: every row but the script has a line; the table is the four runners of the design', () => {
  assert.deepEqual(RUNNER_NAMES, ['claude', 'codex', 'opencode', 'script']);
  assert.deepEqual(RUNNER_NAMES.filter((name) => RUNNERS[name].line), ['claude', 'codex', 'opencode']);
  assert.deepEqual(RUNNER_NAMES.map((name) => RUNNERS[name].readers), ['read', 'unread', 'unread', 'none']);
});

// ---------------------------------------------------------------- nothing else names a runner

const ROOT = join(import.meta.dirname, '../..');
const filesOf = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? filesOf(path) : path.endsWith('.js') ? [path] : [];
});
/** The code of a file without its comments: a runner named in a comment is prose. */
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/** Files that name a runner for another reason than running it, each with that reason. */
const NAMING = {
  // the starter work.yaml init writes shows the default line as a commented example (S's file, 7.2)
  'src/work/core/init.js': 'the commented example line of the starter work.yaml',
  // an example model name in the words that refuse a model: gpt-5-codex is a model, not the runner
  'src/work/core/work-file.js': 'the example model name gpt-5-codex in a refusal',
  // the page: it reads Claude Code's own sessions and counts its processes, what runs on a machine, not what Runline runs
  'src/adapters/claude/': 'the page reads the sessions of Claude Code',
  'src/adapters/index.js': 'the page lists its adapters, Claude Code among them',
  'src/adapters/ralph.js': 'the page reads the files a Claude Code loop writes',
  'src/core/machines.js': 'the count of Claude Code processes the page shows',
  'src/demo/index.js': 'the demo fills that count',
  'src/hosts/metrics.js': 'that count, read on a machine',
  'src/web/views/machines.js': 'that count, shown',
};
const listed = (file) => Object.keys(NAMING).some((one) => (one.endsWith('/') ? file.startsWith(one) : file === one));

test('2.1: no other file of src names a runner, but those listed with their reason', () => {
  const runner = new RegExp(`\\b(?:${RUNNER_NAMES.filter((name) => RUNNERS[name].line).join('|')})\\b`, 'i');
  const naming = filesOf(join(ROOT, 'src')).map((path) => relative(ROOT, path))
    .filter((file) => file !== 'src/work/core/runners.js' && runner.test(code(readFileSync(join(ROOT, file), 'utf8'))));
  assert.deepEqual(naming.filter((file) => !listed(file)), [], 'a file names a runner outside the table');
  assert.deepEqual(Object.keys(NAMING).filter((one) => !naming.some((file) => (one.endsWith('/') ? file.startsWith(one) : file === one))), [], 'a listed file no longer names one: take it off the list');
});

// ---------------------------------------------------------------- the agent in the orders (2.2)

const WORK = readWork(readFileSync(join(ROOT, 'test/fixtures/config/work/ok-agents.yaml'), 'utf8')).work;
const PROJECT = { folder: '/srv/atlas', remote: 'git@git.example:atlas.git', integrationHead: 'c'.repeat(40), work: WORK, problems: [], tasks: {}, numberedFiles: {}, rules: '' };
const itemOn = (name) => ({ id: 'atlas/billing/2.1', project: 'atlas', change: 'billing', task: '2.1', group: '2', title: 'Show the invoices page', folders: [], numbered: [], rank: 0, wait: null, agent: name, checks: [], research: false });
const orderOf = (name, run = 'work') => specOf({ item: itemOn(name), run: { run, n: 1, from: 'a'.repeat(40), base: 'c'.repeat(40) }, project: PROJECT, numbers: [], account: null }).agent;

test('2.2: the order names the task\'s agent with the argument list built from its runner\'s row', () => {
  assert.deepEqual(orderOf('quick'), { name: 'quick', runner: 'codex', model: 'gpt-5-codex', effort: 'low', argv: ['codex', 'exec', '--json', '--model', 'gpt-5-codex', '-c', 'model_reasoning_effort=low', '{text}'] });
  assert.deepEqual(orderOf('careful', 'fix'), { name: 'careful', runner: 'claude', model: 'opus', effort: 'high', argv: ['claude', '-p', '{text}', '--model', 'opus', '--effort', 'high', '--output-format', 'stream-json', '--verbose'] });
  assert.deepEqual(orderOf('codegen'), { name: 'codegen', runner: 'script', model: null, effort: null, argv: ['npm', 'run', 'db:generate'] });
});

test('2.2: with two runners declared, the review runs on an agent of the other runner', () => {
  assert.equal(orderOf('quick', 'review').name, 'careful', 'codex work, reviewed by agents.review on claude');
  assert.equal(orderOf('careful', 'review').name, 'quick', 'claude work, reviewed by the codex agent');
  assert.equal(orderOf('codegen', 'review').name, 'quick', 'a script\'s merge review follows the rule from the default agent');
});

test('review fallback: a fleet with no account of codex orders the review of claude work on agents.review; a machine that takes no work does not count', () => {
  const fleet = (alpha, beta = ['main']) => ({ accounts: { main: { kind: 'subscription' }, team: { kind: 'subscription', runner: 'codex' } }, machines: [{ name: 'alpha', accounts: alpha, slots: 2 }, { name: 'beta', accounts: beta, slots: 0 }] });
  assert.deepEqual([...placeableRunners(fleet(['main'], ['main', 'team']))].toSorted(), ['claude', 'script'], 'beta has no slots: its account of codex places nothing');
  assert.deepEqual([...placeableRunners(fleet(['main', 'team']))].toSorted(), ['claude', 'codex', 'script']);
  const reviewOn = (alpha) => specOf({ item: itemOn('careful'), run: { run: 'review', n: 1, from: 'a'.repeat(40), base: 'c'.repeat(40) }, project: PROJECT, numbers: [], account: null, runners: placeableRunners(fleet(alpha)) }).agent.name;
  assert.equal(reviewOn(['main']), 'careful');
  assert.equal(reviewOn(['main', 'team']), 'quick');
});

test('2.2: the five-line file orders the default agent, its line read from the table, and keeps its command', () => {
  const work = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\n').work;
  const spec = specOf({ item: { ...itemOn(undefined), agent: undefined }, run: { run: 'review', n: 1, from: 'a'.repeat(40) }, project: { ...PROJECT, work }, numbers: [], account: null });
  assert.deepEqual([spec.command, spec.agent], [null, { name: 'default', runner: 'claude', model: null, effort: null, argv: AGENT_COMMAND_DEFAULT.split(' ') }]);
  const own = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\nagents:\n  command: node agent.mjs {file}\n').work;
  const told = specOf({ item: itemOn('default'), run: { run: 'work', n: 1, from: null }, project: { ...PROJECT, work: own }, numbers: [], account: null });
  assert.deepEqual([told.command, told.agent.argv], ['node agent.mjs {file}', ['node', 'agent.mjs', '{file}']]);
});

// ---------------------------------------------------------------- the readers (2.3)

const AT = Date.UTC(2026, 0, 7, 12);
const WHERE = { attempt: 'atlas/billing/2.1/a1', at: AT };
const line = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const heard = (runner, value) => readLine(runner, line(value), WHERE);
const NOTHING = { usage: null, said: null, limit: null };
const sample = (more) => ({ attempt: WHERE.attempt, account: null, at: AT, tokens: null, costUsd: null, window: null, limit: null, ...more });
/** `h:mm` of the machine's own clock, the next one at or after AT. */
const nextAt = (hours, minutes) => {
  const day = new Date(AT);
  day.setHours(hours, minutes, 0, 0);
  return day.getTime() >= AT ? day.getTime() : day.getTime() + 86_400_000;
};

test('a line on stderr is read for the limit words only, by every runner but a script', () => {
  for (const runner of ['claude', 'codex', 'opencode']) {
    const got = readLine(runner, 'Error: rate limit exceeded, retry later', WHERE, 'stderr');
    assert.deepEqual([got.said, got.limit, got.usage?.limit], [null, { resetAt: null }, { resetAt: null }], runner);
    assert.deepEqual(readLine(runner, 'finding: a warning of the command', WHERE, 'stderr'), NOTHING, runner);
  }
  assert.deepEqual(readLine('script', 'rate limit exceeded', WHERE, 'stderr'), NOTHING);
});

test('2.3: Claude: the result is its last message with its usage; a rate limit event is a limit', () => {
  const result = { type: 'result', result: 'Read it.\nfinding: no index on the table', usage: { input_tokens: 10, output_tokens: 20 }, total_cost_usd: 0.4 };
  assert.deepEqual(heard('claude', result), { usage: sample({ tokens: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.4 }), said: 'Read it.\nfinding: no index on the table', limit: null });
  const rejected = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: AT / 1000 + 3600 } };
  assert.deepEqual(heard('claude', rejected).limit, { resetAt: AT + 3_600_000 });
  assert.deepEqual(heard('claude', { type: 'assistant', message: { content: 'finding: not this one' } }), NOTHING, 'only the result is the message');
  assert.deepEqual(heard('claude', 'review: clean'), { ...NOTHING, said: 'review: clean' }, 'a scripted agent prints plain lines: each is said');
});

test('2.3: Claude: an error result with the limit words is a limit, with the reset it names; the answer\'s words never are', () => {
  const reset = Math.floor(AT / 1000) + 7200;
  assert.deepEqual(heard('claude', { type: 'result', is_error: true, result: `Claude AI usage limit reached|${reset}` }).limit, { resetAt: reset * 1000 });
  assert.deepEqual(heard('claude', { type: 'result', is_error: true, result: 'API Error: 429 quota exceeded' }).limit, { resetAt: null });
  assert.equal(heard('claude', { type: 'result', result: 'The handler now answers 429 "too many requests".' }).limit, null);
  assert.equal(heard('claude', 'finding: the rate limit exceeded case has no test').limit, null);
});

test('2.3: Codex: its last agent message, its turn usage, and "try again at 3:05 PM." pauses until then', () => {
  assert.deepEqual(heard('codex', { type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: 'review: clean' } }), { ...NOTHING, said: 'review: clean' });
  assert.deepEqual(heard('codex', { type: 'turn.completed', usage: { input_tokens: 900, cached_input_tokens: 600, output_tokens: 40 } }).usage, sample({ tokens: { input: 900, output: 40, cacheRead: 600, cacheWrite: 0 } }));
  const limited = heard('codex', { type: 'error', message: "You've hit your usage limit. Upgrade to Pro or try again at 3:05 PM." });
  assert.deepEqual(limited, { usage: sample({ limit: { resetAt: nextAt(15, 5) } }), said: null, limit: { resetAt: nextAt(15, 5) } });
  assert.deepEqual(heard('codex', { type: 'turn.failed', error: { message: 'stream error: too many requests; try again at 9:30 AM' } }).limit, { resetAt: nextAt(9, 30) });
  assert.deepEqual(heard('codex', 'ERROR: quota exceeded, try again at 23:59').limit, { resetAt: nextAt(23, 59) });
});

test('2.3: OpenCode and Codex are unread: any line with the limit words pauses, with no reset guessed', () => {
  for (const words of ['quota exceeded', 'Too many requests', 'rate limit reached', 'You are rate-limited', 'weekly limit hit, limit resets Monday', "You’ve hit your session limit"]) {
    assert.deepEqual(heard('opencode', words), { usage: sample({ limit: { resetAt: null } }), said: words, limit: { resetAt: null } }, words);
    assert.deepEqual(heard('codex', { type: 'item.completed', item: { type: 'agent_message', text: words } }).limit, { resetAt: null }, words);
  }
  assert.deepEqual(heard('opencode', 'review: clean'), { ...NOTHING, said: 'review: clean' });
  assert.deepEqual(heard('opencode', 'the limit of the page is 20 rows'), { ...NOTHING, said: 'the limit of the page is 20 rows' });
});

test('2.3: a script has nothing to read: no usage, no message, no limit, whatever it prints', () => {
  for (const printed of ['npm WARN too many requests', line({ type: 'result', result: 'x', total_cost_usd: 1 })]) assert.deepEqual(heard('script', printed), NOTHING);
});

test('2.3: odd lines give nothing and never throw', () => {
  for (const runner of RUNNER_NAMES) {
    for (const odd of ['', '[1,2]', 'null', '{"type":"item.completed","item":null}', '{"type":"turn.completed","usage":"many"}', '{"type":"error"}']) {
      const got = heard(runner, odd);
      assert.equal(got.limit, null, `${runner} ${odd}`);
      assert.ok(got.usage === null || got.usage.tokens === null, `${runner} ${odd}`);
    }
  }
});
