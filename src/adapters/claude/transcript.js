// One agent transcript: JSON lines, undocumented, seen in December 2026.
// Only the head and the tail are read, except when one entry is opened.

import { basename, isAbsolute, relative } from 'node:path';
import { eachLine, isEnvFile } from '../lib/files.js';
import { commandTitle } from './command.js';
import { clean, firstLine, opaque } from '../lib/text.js';

const TAIL = 512 * 1024;
const MOST = 8 * 1024 * 1024;
const ACTIVITY = 4 * 1024 * 1024;
const ENTRIES = 300;
const KNOWN = new Set(['user', 'assistant', 'attachment', 'api-request', 'api-request-blob', 'api-request-shape', 'fork-context-ref', 'system', 'summary', 'progress']);

/** A line as an object; null when it cannot be read. */
function parse(line) {
  try {
    const value = JSON.parse(line.text);
    return typeof value === 'object' && KNOWN.has(value?.type) ? value : null;
  } catch {
    return null;
  }
}

const timeOf = (value) => {
  const at = Date.parse(value.timestamp);
  return Number.isNaN(at) ? null : at;
};
const content = (value) => {
  const c = value.message?.content;
  return typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c.filter((b) => typeof b === 'object' && b) : [];
};
const textOf = (value) => content(value).filter((b) => b.type === 'text').map((b) => b.text).join('\n');

/** Where it works, when it began and what it was asked. */
export async function readHead({ path }, signal) {
  const head = { cwd: null, startedAt: null, asked: null, whole: false };
  let lines = 0;
  for await (const line of eachLine(path, { signal, longest: 1024 * 1024 })) {
    if ((lines += 1) > 30) break;
    const value = line.text && parse(line);
    if (!value) continue;
    head.cwd ??= typeof value.cwd === 'string' ? value.cwd : null;
    head.startedAt ??= timeOf(value);
    // The first lines are the request; the last of them is the agent's own.
    if (value.type === 'user') head.asked = textOf(value) || head.asked;
    else if (head.cwd && head.startedAt !== null) {
      head.whole = true;
      break;
    }
  }
  head.asked = clean(task(head.asked), 4000);
  return head;
}

/** A workflow puts a notice before the task and indents the task. */
function task(text) {
  if (!text?.startsWith('[Workflow harness')) return text;
  const own = text.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.slice(2)).join('\n');
  return own.trim() ? own : text;
}

/** The last sign, what it does, the files it wrote and how it ended, from the last part of the file. */
export async function readTail({ path, size }, cwd, signal) {
  for (let part = TAIL; ; part *= 4) {
    const tail = await readPart(path, Math.max(0, size - part), cwd, signal);
    if (tail.lastSignAt !== null || part >= size || part >= MOST) return tail;
  }
}

async function readPart(path, from, cwd, signal) {
  // `lastResultAt` stays when later work takes `end` away.
  const tail = { lastSignAt: null, lastResultAt: null, message: null, doing: null, files: new Set(), end: null, skipped: 0 };
  for await (const line of eachLine(path, { from, signal })) {
    const value = line.tooLong ? null : parse(line);
    if (!value) {
      if (line.tooLong || (!line.partial && line.text.trim())) tail.skipped += 1;
      continue;
    }
    const at = timeOf(value);
    if (at !== null) tail.lastSignAt = Math.max(tail.lastSignAt ?? 0, at);
    if (value.type === 'assistant') readAssistant(tail, value, at, cwd);
    else if (value.type === 'user') readUser(tail, value, at);
    else if (value.type === 'attachment' && value.attachment?.type === 'structured_output') resulted(tail, at, null);
  }
  return { ...tail, files: [...tail.files].sort() };
}

function resulted(tail, at, text) {
  tail.end = { kind: 'result', at, text };
  tail.lastResultAt = at;
}

function readAssistant(tail, value, at, cwd) {
  const text = textOf(value);
  if (value.isApiErrorMessage) tail.end = { kind: 'stopped', at, cause: firstLine(text) };
  else if (text && value.message?.stop_reason === 'end_turn') resulted(tail, at, clean(text, 4000));
  if (text.trim()) tail.message = tail.doing = firstLine(text);
  for (const block of content(value)) {
    if (block.type !== 'tool_use') continue;
    tail.end = null;
    tail.doing = [tail.message, titleOf(block, cwd) ?? clean(block.name)].filter(Boolean).join('\n');
    if (['Write', 'Edit', 'NotebookEdit'].includes(block.name)) {
      const file = fileOf(block, cwd);
      if (file) tail.files.add(file);
    }
  }
}

function readUser(tail, value, at) {
  const text = textOf(value);
  if (text.startsWith('[Request interrupted by user')) tail.end = { kind: 'stopped', at, cause: 'interrupted by the user' };
  else if (text) tail.end = null; // asked something more
}

/** A file inside the agent's folder by its path there, another by its name. */
function fileOf({ input }, cwd) {
  const path = input?.file_path ?? input?.notebook_path;
  if (typeof path !== 'string') return null;
  const inside = isAbsolute(path) ? relative(cwd ?? '/', path) : path;
  return clean(inside.startsWith('..') || isAbsolute(inside) ? basename(path) : inside);
}

/** The tool's own words for what it does, never its command. */
const titleOf = (block, cwd) => firstLine(block.input?.description) ?? fileOf(block, cwd) ?? hint(block, cwd);

/** The program, the host or the skill. */
function hint({ name, input }, cwd) {
  if (name === 'Bash') return clean(commandTitle(input?.command, cwd));
  if (name === 'Skill') return clean(input?.skill);
  return name === 'WebFetch' && URL.canParse(input?.url) ? clean(new URL(input.url).hostname) : null;
}

const toolId = (id) => `claude:${opaque('tool', id)}`;
const messageId = (value, text) => `claude:${opaque('message', value.uuid ?? value.timestamp, text)}`;
const ended = (block) => block.type === 'tool_result' && block.tool_use_id;

/** The last entries, without commands and outputs. */
export async function readActivity({ path, size }, cwd, signal) {
  const entries = new Map();
  for await (const line of eachLine(path, { from: Math.max(0, size - ACTIVITY), signal })) {
    const value = line.text && parse(line);
    if (!value) continue;
    const at = timeOf(value);
    for (const block of content(value)) {
      if (value.type === 'assistant' && block.type === 'tool_use' && block.id) {
        const id = toolId(block.id);
        entries.set(id, { id, at, tool: clean(block.name), title: titleOf(block, cwd), durationMs: null, ok: null, more: true });
      } else if (value.type === 'assistant' && block.type === 'text' && block.text?.trim()) {
        const id = messageId(value, block.text);
        entries.set(id, { id, at, tool: null, title: firstLine(block.text) ?? 'Message', durationMs: null, ok: null, more: true });
      } else if (value.type === 'user' && ended(block)) {
        const entry = entries.get(toolId(block.tool_use_id));
        if (!entry) continue;
        entry.ok = block.is_error !== true;
        entry.durationMs = at === null || entry.at === null ? null : Math.max(0, at - entry.at);
      }
    }
  }
  return [...entries.values()].slice(-ENTRIES);
}

/** One entry, looked for in the whole file, a line at a time. */
export async function readOpened({ path }, entryId, signal) {
  let use = null;
  for await (const line of eachLine(path, { signal })) {
    const value = line.text && parse(line);
    if (!value) continue;
    for (const block of content(value)) {
      if (use) {
        if (ended(block) && block.tool_use_id === use.id) return opened(use, block);
      } else if (value.type === 'assistant' && block.type === 'tool_use' && block.id && toolId(block.id) === entryId) use = block;
      else if (value.type === 'assistant' && block.type === 'text' && block.text?.trim() && messageId(value, block.text) === entryId) {
        return { input: null, output: clean(block.text, 20_000) };
      }
    }
  }
  return use && opened(use, null);
}

// `.env` after anything but the name of an object of a program, and the globs that find it.
const PROGRAM = String.raw`(?<!\b(?:process|meta|Deno|Bun|globalThis))`;
const ENV = new RegExp(String.raw`${PROGRAM}\.env(?:rc)?(?![A-Za-z0-9])|(?<![\w\])])\.e(?:nv?)?[*?[{]|(?:^|\s)\.\*(?=\s|;|$)`, 'im');
const ENV_HEADING = new RegExp(String.raw`^\W*(?:[\w.-]+\/)*[\w-]*${PROGRAM}\.env[\w.-]*\W*$`, 'im');
const ENV_LINE = new RegExp(String.raw`^.*(?:^|\/)[\w-]*${PROGRAM}\.env[\w.-]*[:-].*$`, 'gim');
const PATHS = ['file_path', 'notebook_path', 'path', 'pattern', 'glob'];
const WRITERS = new Set(['Write', 'Edit', 'NotebookEdit', 'Read', 'Grep', 'Glob', 'Agent', 'Task', 'Skill']);

/** Nothing of an env file leaves: neither what went in nor what came out. */
function opened({ name, input = {} }, result) {
  const given = name === 'Bash' && typeof input?.command === 'string' ? input.command : JSON.stringify(input ?? {}, null, 2);
  const paths = PATHS.map((field) => input?.[field]).filter((v) => typeof v === 'string');
  const touches = paths.some((p) => ENV.test(p) || isEnvFile(p)) || (!WRITERS.has(name) && ENV.test(given));
  if (!touches) return { input: clean(given, 20_000), output: result && clean(outputOf(result.content), 20_000) };
  return { input: ['Not shown: it touches an env file.', ...paths.map((p) => clean(p))].join('\n'), output: result && 'Not shown: it touches an env file.' };
}

function outputOf(c) {
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (typeof b?.text === 'string' ? b.text : `[${b?.type ?? 'unknown'}]`)).join('\n') : '';
  // a search may answer with lines of an env file, or with its name and then its lines
  const heading = text.match(ENV_HEADING);
  const before = heading ? `${text.slice(0, heading.index)}Not shown: what follows the name of an env file.` : text;
  return before.replace(ENV_LINE, 'Not shown: a line of an env file.');
}
