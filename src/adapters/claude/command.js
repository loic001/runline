// A few words for a shell command, the most telling of its programs: the program, a known sub-command, the name of
// a file inside the folder. Never any other argument.

import { basename, isAbsolute, relative } from 'node:path';
import { isEnvFile } from '../lib/files.js';

const list = (words) => new Set(words.split(' '));
const SILENT = list('cd pushd popd export set unset source echo printf sleep true false for case in done fi esac function return exit break continue local declare read shopt trap wait test [ [[ : { }');
const BEFORE = list('do then else elif if while until time sudo nohup exec env command ! {');
// They prepare or read; what comes with them says more.
const MINOR = list('cat sed head tail less grep rg find ls wc awk sort uniq cut tr tee xargs jq date pwd which mktemp mkdir rm cp mv touch ln chmod kill pkill ps');
const GIT_WRITES = list('apply checkout cherry-pick clean clone commit merge mv pull push rebase reset restore revert rm stash switch tag worktree');
const SCRIPTS = list('test tests build lint start dev check typecheck format e2e coverage');
const KNOWN = {
  git: list('add apply blame branch checkout cherry-pick clean clone commit diff fetch grep log ls-files merge mv pull push rebase reset restore revert rm show stash status switch tag worktree'),
  node: list('--test --check --run'), npm: list('test ci install run exec pack audit'), pnpm: list('test install run exec build lint add'), yarn: list('test install run build lint add'), bun: list('test install run build'),
  npx: list('eslint tsc prettier vitest jest playwright tsx openspec biome'), cargo: list('test build check clippy fmt run'), go: list('test build vet run mod'),
  docker: list('build run ps logs compose exec'), make: SCRIPTS, python: list('-m'), python3: list('-m'), openspec: list('list show status validate archive'),
};
const RUNS = list('npm pnpm yarn bun');
const TELLING = list('tsc eslint prettier vitest jest playwright pytest make');
const FILES = list('cat sed head tail less grep rg wc node npx bash sh python python3 cp mv rm touch tsc eslint prettier vitest jest diff jq git');
const FILE = /^[\w@./-]*\w\.(?:[cm]?[jt]sx?|json|md|css|html|sql|py|rb|go|rs|java|kt|swift|sh|ya?ml|toml|txt|svg|vue|svelte|prisma)$/;

const PART = /(\n|&&|\|\|?|;|&)|"(?:\\.|[^"\\])*"?|'[^']*'?|(?:\\.|[^\s"'|&;<>()])+|[<>()]/g;

/**
 * Words of the first lines, as [[word]], one list per simple command. A quoted word is
 * null, one quoted in part is what comes before; what `$( )` runs is left out.
 */
function simpleCommands(text) {
  const all = [[]];
  let depth = 0; // inside $( )
  let end = -1; // of the last word
  let last = '';
  for (const { 0: part, 1: separator, index } of text.slice(0, 4000).split('<<', 1)[0].matchAll(PART)) {
    const words = all.at(-1);
    const joins = index === end;
    if (part === '(' && (depth || (joins && last.endsWith('$')))) depth += 1;
    else if (part === ')' && depth) {
      depth -= 1;
      end = index + 1;
    } else if (depth) continue;
    else if (separator || part === ')') all.push([]);
    else if (!/^[<>()]$/.test(part)) {
      if (!joins) words.push(/^["']/.test(part) ? null : part);
      end = index + part.length;
      last = part;
    }
  }
  return all;
}

export function commandTitle(command, cwd) {
  if (typeof command !== 'string') return null;
  let outside = false; // after a `cd` elsewhere, a file is not of this folder
  let best = { rank: 0, words: null };
  for (const given of simpleCommands(command)) {
    const words = given.slice(given.findIndex((w) => w === null || (!BEFORE.has(w) && !/^\w+=/.test(w))));
    const name = words[0];
    if (!name || /^\w+=/.test(name) || BEFORE.has(name)) continue;
    if (name === 'cd') outside = !inFolder(words[1], cwd);
    if (SILENT.has(name)) continue;
    const known = /^[a-z][a-z-]{0,14}\d{0,2}$/.test(name);
    const rank = known ? rankOf(name, words.slice(1)) : 2;
    if (rank > best.rank) best = { rank, words: known ? title(name, words.slice(1), outside ? null : cwd) : null };
  }
  return best.words;
}

/** 3: tests, builds and what changes the repository. 1: what prepares or reads. */
function rankOf(name, args) {
  if (name === 'git') return GIT_WRITES.has(args.find((w) => KNOWN.git.has(w))) ? 3 : 1;
  if (MINOR.has(name)) return 1;
  return TELLING.has(name) || args.some((w) => KNOWN[name]?.has(w)) ? 3 : 2;
}

function title(name, args, cwd) {
  const said = [name];
  const at = args.findIndex((w) => KNOWN[name]?.has(w));
  if (at >= 0) said.push(args[at]);
  if (at >= 0 && args[at] === 'run' && RUNS.has(name) && SCRIPTS.has(args[at + 1])) said.push(args[at + 1]);
  const file = FILES.has(name) && cwd !== null && args.find((w) => w && FILE.test(w) && !isEnvFile(w) && inFolder(w, cwd));
  if (file) said.push(basename(file));
  return said.join(' ');
}

function inFolder(path, cwd) {
  if (typeof path !== 'string' || /[$~*]/.test(path)) return false;
  const inside = isAbsolute(path) ? relative(cwd ?? '/', path) : path;
  return (!isAbsolute(path) || cwd) && !inside.split('/').includes('..') && !isAbsolute(inside);
}
