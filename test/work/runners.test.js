// The runner table (runline-runners, group 2): the argument list of each row, and the readers
// of each runner's output. Pure. Invented project atlas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DEFAULT_RUNNER, RUNNERS, RUNNER_NAMES, argvOf } from '../../src/work/core/runners.js';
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

test('2.2: the five-line file orders the default agent, its line read from the table, and keeps its command', () => {
  const work = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\n').work;
  const spec = specOf({ item: { ...itemOn(undefined), agent: undefined }, run: { run: 'review', n: 1, from: 'a'.repeat(40) }, project: { ...PROJECT, work }, numbers: [], account: null });
  assert.deepEqual([spec.command, spec.agent], [null, { name: 'default', runner: 'claude', model: null, effort: null, argv: AGENT_COMMAND_DEFAULT.split(' ') }]);
  const own = readWork('version: 1\nproject: atlas\nintegration: integ/main\nrun: [billing]\ntests: { full: npm test }\nagents:\n  command: node agent.mjs {file}\n').work;
  const told = specOf({ item: itemOn('default'), run: { run: 'work', n: 1, from: null }, project: { ...PROJECT, work: own }, numbers: [], account: null });
  assert.deepEqual([told.command, told.agent.argv], ['node agent.mjs {file}', ['node', 'agent.mjs', '{file}']]);
});
