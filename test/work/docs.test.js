// docs/work.md and the README show the two files: every example is read by the readers,
// every refusal shown is the one the reader gives, and the output shown is the output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FLEET_FILE, readFleet } from '../../src/hosts/config.js';
import { workMain } from '../../src/work/cli.js';
import { UNITS, WORK_FILE, formatProblem, readWork } from '../../src/work/core/index.js';
import { workplace } from '../places.js';
import { validate } from './json-schema.js';

const ROOT = join(import.meta.dirname, '../..');
const DOCS = readFileSync(join(ROOT, 'docs/work.md'), 'utf8');
const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
const READ = { [WORK_FILE]: (text) => readWork(text), [FLEET_FILE]: (text) => readFleet(text) };
const schema = (file) => JSON.parse(readFileSync(join(ROOT, 'schemas', file === WORK_FILE ? 'work.schema.json' : 'fleet.schema.json'), 'utf8'));

/** The yaml examples of a text: `[{ file, refused, text, says }]`. Each begins with `# <file>` or `# <file>, refused`. */
function examples(markdown) {
  return [...markdown.matchAll(/```yaml\n# (\.runline\/(?:work|fleet)\.yaml)(, refused)?[^\n]*\n([^]*?)```(?:\n\n```text\n([^]*?)```)?/g)]
    .map(([, file, refused, text, says]) => ({ file, refused: Boolean(refused), text: `# ${file}\n${text}`, says: says ?? null }));
}

for (const [name, markdown, least] of [['docs/work.md', DOCS, 6], ['README.md', README, 2]]) {
  test(`${name}: every example is read, and every refusal shown is the one given`, () => {
    const all = examples(markdown);
    assert.equal(all.length, (markdown.match(/```yaml\n/g) ?? []).length, 'every yaml block says which file it is');
    assert.ok(all.length >= least, `${all.length} examples`);
    for (const example of all) {
      const got = READ[example.file](example.text);
      if (example.refused) {
        assert.ok(example.says, `a refused example shows what is said:\n${example.text}`);
        assert.equal(`${got.problems.map(formatProblem).join('\n')}\n`, example.says, example.text);
      } else {
        assert.deepEqual(got.problems, [], example.text);
        assert.equal(example.says, null);
      }
    }
    assert.ok(all.some((e) => e.file === WORK_FILE && !e.refused) && all.some((e) => e.file === FLEET_FILE && !e.refused));
  });
}

test('the examples are the ones of the design: the five lines, the whole work file, the fleet', () => {
  const good = (file) => examples(DOCS).filter((e) => e.file === file && !e.refused).map((e) => READ[file](e.text));
  const [smallest, whole] = good(WORK_FILE);
  assert.equal(examples(DOCS).find((e) => e.file === WORK_FILE).text.trim().split('\n').length, 6, 'five lines, below the one that names the file');
  assert.equal(smallest.defaults.length, 14);
  assert.deepEqual(whole.defaults, []);
  assert.deepEqual(whole.work.run.map((item) => item.change), ['billing', 'search']);
  const [fleet] = good(FLEET_FILE);
  assert.deepEqual(fleet.fleet.machines.map((m) => [m.name, m.work]), [['alpha', true], ['laptop', true], ['viewer', false]]);
  // and the README shows the same project and the same fleet
  const readme = examples(README);
  assert.deepEqual(READ[WORK_FILE](readme.find((e) => e.file === WORK_FILE).text).work, smallest.work);
  assert.deepEqual(READ[FLEET_FILE](readme.find((e) => e.file === FLEET_FILE).text).fleet, fleet.fleet);
});

test('what runline work check prints in the docs is what it prints', async (t) => {
  const shown = /```text\n\$ runline work check\n([^]*?)```/.exec(DOCS)[1];
  const root = workplace(t).folder('atlas');
  mkdirSync(join(root, '.runline'));
  const whole = (file) => examples(DOCS).filter((e) => e.file === file && !e.refused).at(file === WORK_FILE ? 1 : 0).text;
  writeFileSync(join(root, WORK_FILE), whole(WORK_FILE));
  writeFileSync(join(root, FLEET_FILE), whole(FLEET_FILE));
  const out = [];
  const code = await workMain(['check'], { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: root, hostname: 'box' });
  assert.equal(code, 0);
  assert.equal(out.join(''), shown);
});

test('the docs tell every section, every key, every unit, both commands and where the schemas are', () => {
  for (const key of Object.keys(schema(WORK_FILE).properties)) assert.match(DOCS, new RegExp(`\`${key}\``), key);
  for (const key of ['change', 'waits', 'full', 'folders', 'folder', 'name', 'rules', 'timeLimit', 'attempts', 'removeEnv', 'blockHosts', 'protect']) assert.match(DOCS, new RegExp(`\`${key}\``), key);
  for (const key of [...Object.keys(schema(FLEET_FILE).properties), ...Object.keys(schema(FLEET_FILE).$defs.machine.properties), 'load', 'freeMemory', 'freeDisk', 'kind', 'monthlyCap']) assert.match(DOCS, new RegExp(`\`${key}\``), key);
  for (const unit of Object.values(UNITS)) assert.ok(DOCS.includes(unit.takes.split(', as ')[1].split(' or ')[0]), unit.takes);
  for (const word of ['runline work check', 'runline work init', 'schemas/work.schema.json', 'schemas/fleet.schema.json', 'runline.hosts.json', 'did you mean', 'anchors', 'on-power', 'awake', 'subscription', 'api-key']) assert.ok(DOCS.includes(word), word);
  assert.match(README, /docs\/work\.md/);
  assert.match(README, /\.runline\/fleet\.yaml/);
});

test('the schema accepts the examples of the docs too', async () => {
  const { parseYaml, toPlain } = await import('../../src/work/core/index.js');
  for (const example of [...examples(DOCS), ...examples(README)].filter((e) => !e.refused)) {
    assert.deepEqual(validate(schema(example.file), toPlain(parseYaml(example.text).root)), [], example.text);
  }
});

test('the docs and what is new in the README name an invented project and fleet only', () => {
  const section = README.slice(README.indexOf('## Run work on your machines'), README.indexOf('## States'));
  assert.ok(section.length > 200);
  for (const [name, text] of [['docs/work.md', DOCS], ['README.md, the two work files', section]]) {
    const all = (pattern) => [...new Set(text.match(pattern) ?? [])].sort();
    assert.deepEqual(all(/\b\d+\.\d+\.\d+\.\d+\b/g).filter((ip) => !/^10\.0\.0\.\d+$/.test(ip)), [], name);
    assert.deepEqual(all(/[\w.-]+@[\w.-]+/g).filter((login) => !/^dev@10\.0\.0\.\d+$/.test(login) && !['user@host', 'password@host', 'img@sha256', 'postgres@localhost'].includes(login)), [], name);
    assert.deepEqual(all(/\b[\w-]+(?:\.[\w-]+)*\.(?:com|io|net|org|dev|fr|ch)\b/g), [], name);
    assert.deepEqual(all(/\/(?:home|Users)\/[\w./-]+/g), [], name);
  }
});

// ---------------------------------------------------------------- the newcomer's path, run as written

/** The commands of the `sh` blocks of a text, a line each, without their comments. */
const commands = (markdown) => [...markdown.matchAll(/```sh\n([^]*?)```/g)].flatMap(([, block]) => block.split('\n')).map((line) => line.replace(/\s+#.*$/, '').trim()).filter(Boolean);

/** A line as a shell reads it here: `NAME="value" ...` assignments, then the words; double quotes keep spaces. */
function words(line) {
  const all = [...line.matchAll(/(?:[^\s"]+|"[^"]*")+/g)].map(([word]) => word.replaceAll('"', ''));
  const env = {};
  while (/^[A-Z_]+=/.test(all[0])) {
    const [name, ...value] = all.shift().split('=');
    env[name] = value.join('=');
  }
  return { env, words: all };
}

const FIRST_RUN = DOCS.slice(DOCS.indexOf('## First run, in two commands'), DOCS.indexOf('## The two files'));
const README_WORK = README.slice(README.indexOf('## Run work on your machines'), README.indexOf('## States'));

test('the first run, as README.md and docs/work.md write it: every command runs as written, in that order, and what local prints is what it prints', async (t) => {
  assert.deepEqual(commands(README_WORK), ['runline work init', 'runline work local', 'runline work check']);
  assert.deepEqual(commands(FIRST_RUN), ['runline work init', 'runline work local', 'runline work ctl approve --project atlas --stage production --commit <commit>', 'runline work local --as maya']);
  const { world } = await import('./e2e/world.js');
  const { runLocal, localFolder } = await import('../../src/work/local.js');
  const { runCtl } = await import('../../src/work/ctl.js');
  const w = world({ small: true });
  t.after(() => rmSync(localFolder(w.root), { recursive: true, force: true }));
  t.after(w.cleanup);
  rmSync(join(w.root, FLEET_FILE)); // a project's checkout, with its work file and no fleet
  const USER = { USER: 'lee' };
  const run = async (line) => {
    const { env, words: [runline, work, verb, ...rest] } = words(line.replaceAll('<commit>', w.integrationHead()));
    assert.deepEqual([runline, work], ['runline', 'work'], line);
    const out = [];
    const io = { print: (text) => out.push(text), complain: (text) => out.push(text), cwd: w.root, hostname: 'laptop' };
    // every command is typed by one unix user, the one at the keyboard of local --as maya
    const code = verb === 'local' ? await runLocal(rest, { ...io, env: { ...w.env, ...USER, ...env } })
      // with no coordinator running, the approval waits for the next start: ctl says so at once
      : verb === 'ctl' ? await runCtl(rest, { ...io, env: { ...USER, ...env } })
        : await workMain([verb, ...rest], io);
    return { code, out: out.join('') };
  };
  const said = [];
  for (const line of commands(FIRST_RUN)) {
    const got = await run(line);
    said.push(got);
    assert.equal(got.code, line.includes(' ctl ') ? 1 : 0, `${line}\n${got.out}`);
  }
  const head = w.integrationHead();
  assert.deepEqual(w.deploys().filter((d) => d.commit === head).map((d) => d.stage), ['development', 'staging', 'production']);
  assert.equal((await run('runline work check')).code, 0, 'check reads what init wrote');
  // every line the docs show of the first local is one it printed, shas and folders aside
  const same = (text) => text.replace(/[0-9a-f]{40}/g, 'SHA').replace(/[0-9a-f]{12}/g, 'SHA').replace(/attempts run in \S+/, 'attempts run in FOLDER');
  const shown = /```text\n(runline work local: [^]*?)```/.exec(FIRST_RUN)[1].split('\n').filter(Boolean).map(same);
  const printed = new Set(said[1].out.split('\n').map(same));
  assert.deepEqual(shown.filter((line) => !printed.has(line)), [], said[1].out);
});

test('the tags of docs/work.md are read as it says: each task its agent, its checks and its research flag', async () => {
  const { readTasks } = await import('../../src/work/core/queue.js');
  const shown = /```markdown\n(## 1\. Client \[agent: codegen\][^]*?)```/.exec(DOCS)[1];
  assert.deepEqual(readTasks(shown, 'billing').map((t) => [t.task, t.title, t.tags]), [
    ['1.1', 'Generate the client from the schema', { agent: 'codegen', checks: [], research: false }],
    ['2.1', 'Show the invoices, and verify the list is paged', { agent: 'quick', checks: ['e2e'], research: false }],
    ['2.2', 'Find which totals the old page rounds, and write them down', { agent: 'quick', checks: [], research: true }],
    ['2.3', 'Round the totals as the old page did', { agent: 'careful', checks: ['types'], research: false }],
  ]);
  for (const word of ['agents.use', 'agents.default', 'agents.review', 'agents.fixes', 'tests.named', '[research]', 'runline work plan', 'runline work local', 'Tested: ']) assert.ok(DOCS.includes(word), word);
});
