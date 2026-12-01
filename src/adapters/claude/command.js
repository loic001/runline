// A few words for a shell command: the program, a known sub-command, the name of
// a file inside the folder. Never any other argument.

import { basename, isAbsolute, relative } from 'node:path';
import { isEnvFile } from '../lib/files.js';

const list = (words) => new Set(words.split(' '));
const SILENT = list('cd export set unset source echo printf sleep true for while until if case local read shopt trap wait');
const BEFORE = list('do then else time sudo nohup exec env command !');
const SCRIPTS = list('test tests build lint start dev check typecheck format e2e coverage');
const KNOWN = {
  git: list('add apply blame branch checkout cherry-pick clean clone commit diff fetch grep log ls-files merge mv pull push rebase reset restore revert rm show stash status switch tag worktree'),
  node: list('--test --check --run'), npm: list('test ci install run exec pack audit'), pnpm: list('test install run exec build lint add'), yarn: list('test install run build lint add'), bun: list('test install run build'),
  npx: list('eslint tsc prettier vitest jest playwright tsx openspec biome'), cargo: list('test build check clippy fmt run'), go: list('test build vet run mod'),
  docker: list('build run ps logs compose exec'), make: SCRIPTS, python: list('-m'), python3: list('-m'), openspec: list('list show status validate archive'),
};
const RUNS = list('npm pnpm yarn bun');
const FILES = list('cat sed head tail less grep rg wc node npx bash sh python python3 cp mv rm touch tsc eslint prettier vitest jest diff jq git');
const FILE = /^[\w@./-]*\w\.(?:[cm]?[jt]sx?|json|md|css|html|sql|py|rb|go|rs|java|kt|swift|sh|ya?ml|toml|txt|svg|vue|svelte|prisma)$/;

/** Words of the first lines, as [[word]], one list per simple command. A quoted word is null. */
function simpleCommands(text) {
  const all = [[]];
  for (const [part, end] of text.slice(0, 4000).split('<<', 1)[0].matchAll(/(\n|&&|\|\|?|;|&)|"(?:\\.|[^"\\])*"?|'[^']*'?|(?:\\.|[^\s"'|&;<>()])+|[<>()]/g)) {
    if (end) all.push([]);
    else if (!/^[<>()]$/.test(part)) all.at(-1).push(/^["']/.test(part) ? null : part);
  }
  return all;
}

export function commandTitle(command, cwd) {
  if (typeof command !== 'string') return null;
  let outside = false; // after a `cd` elsewhere, a file is not of this folder
  for (const given of simpleCommands(command)) {
    const words = given.slice(given.findIndex((w) => w === null || (!BEFORE.has(w) && !/^\w+=/.test(w))));
    const name = words[0];
    if (!name || /^\w+=/.test(name) || BEFORE.has(name)) continue;
    if (name === 'cd') outside = !inFolder(words[1], cwd);
    if (SILENT.has(name)) continue;
    if (!/^[a-z][a-z-]{0,14}\d{0,2}$/.test(name)) return null;
    return title(name, words.slice(1), outside ? null : cwd);
  }
  return null;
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
