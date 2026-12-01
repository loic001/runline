// Where an agent works: an agent may be started in one folder and told to work in another.

import { homedir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { eachLine } from '../lib/files.js';

const PART = 512 * 1024; // read at each end of the transcript
const WORD = String.raw`("[^"\n]+"|'[^'\n]+'|[^\s;&|()<>"']+)`;
const GOES = new RegExp(String.raw`(?:^|[\s;&|(])(?:cd|pushd|git\s+-C)\s+${WORD}`, 'g');
const NAMES = /(?:^|[\s"'=])(\/[^\s"'=;|&()<>]+)/g;
const NO_PROJECT = /^\/(?:private\/)?(?:tmp|var|dev|etc|usr|opt|bin|sbin|System|Library|Applications)(?:\/|$)/;

/**
 * Folders with the number of times: `work`, those it writes in or goes to, and `seen`,
 * those it only names or reads. From the head and the tail.
 */
export async function readWork({ path, size }, startedIn, signal) {
  const found = { work: new Map(), seen: new Map() };
  for (const from of size > PART ? [0, Math.max(PART, size - PART)] : [0]) {
    let length = 0;
    for await (const line of eachLine(path, { from, signal })) {
      if ((length += line.text?.length ?? PART) > PART) break;
      if (line.text?.includes('"tool_use"')) readLine(found, line.text, startedIn);
    }
  }
  return found;
}

function readLine({ work, seen }, text, startedIn) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return; // counted by who reads the whole tail
  }
  if (value?.type !== 'assistant' || !Array.isArray(value.message?.content)) return;
  const add = (to, folder) => typeof folder === 'string' && isAbsolute(folder) && to.set(folder, (to.get(folder) ?? 0) + 1);
  if (value.cwd !== startedIn) add(work, value.cwd);
  for (const { type, name, input } of value.message.content) {
    if (type !== 'tool_use' || !input) continue;
    const file = input.file_path ?? input.notebook_path;
    if (typeof file === 'string') add(['Write', 'Edit', 'NotebookEdit'].includes(name) ? work : seen, dirname(file));
    add(seen, input.path);
    if (typeof input.command !== 'string') continue;
    const command = input.command.slice(0, 20_000);
    const goes = [...command.matchAll(GOES)].map(([, word]) => resolved(word.replace(/^["']|["']$/g, '')));
    const names = [...command.matchAll(NAMES)].map(([, name]) => name).filter((name) => !NO_PROJECT.test(name));
    for (const folder of goes) add(work, folder);
    for (const name of names) add(seen, name);
    // A command that names no other place runs where the agent is.
    if (!goes.some(Boolean) && !names.length) add(work, value.cwd ?? startedIn);
  }
}

/** Null when the word is not a whole address. */
const resolved = (word) => (word.startsWith('~/') ? resolve(homedir(), word.slice(2)) : isAbsolute(word) ? resolve(word) : null);

/** `paths`: the folder and its worktrees. Gives where it works among them, false for elsewhere, null when nothing tells. */
export function placeOf({ work, seen }, startedIn, paths) {
  const inside = (folder) => paths.find((p) => folder === p || folder.startsWith(p.endsWith('/') ? p : `${p}/`));
  const told = (folders) => {
    const here = new Map();
    let elsewhere = 0;
    for (const [folder, times] of folders) {
      const place = inside(folder);
      if (place) here.set(place, (here.get(place) ?? 0) + times);
      else if (!NO_PROJECT.test(folder) && !folder.includes('/.claude/')) elsewhere += times;
    }
    const [most] = [...here].sort((a, b) => b[1] - a[1]);
    const total = [...here.values()].reduce((a, b) => a + b, 0);
    return most && total >= elsewhere ? most[0] : elsewhere ? false : null;
  };
  const works = told(work);
  const started = startedIn === null ? null : inside(startedIn) ?? false;
  return works ?? (started || told(seen) || started);
}
