// One workflow: its journal, its script and, once it ended, its run file.

import { eachLine, readText } from '../lib/files.js';
import { clean, firstLine } from '../lib/text.js';

const OUTCOMES = new Set(['done', 'partial', 'blocked']);
const isObject = (v) => typeof v === 'object' && v !== null;

/** Agents in order of start, `{ key, label, phase, end }`, and the agents of lines that cannot be read. */
export async function readJournal({ path }, signal) {
  const agents = new Map();
  const unread = new Map();
  let skipped = 0;
  for await (const line of eachLine(path, { signal })) {
    let value = null;
    try {
      value = JSON.parse(line.text);
    } catch {
      // counted below
    }
    const { type, agentId } = value ?? {};
    const own = typeof agentId === 'string' ? agents.get(agentId) : null;
    if (type === 'launched') continue;
    if (type === 'started' && typeof agentId === 'string') {
      agents.set(agentId, { key: typeof value.key === 'string' ? value.key : agentId, label: clean(value.label), phase: clean(value.phase), end: null });
    } else if (type === 'result' && own) own.end = { kind: 'result', ...readResult(value.result) };
    else if (type === 'failed' && own) own.end = { kind: 'stopped' };
    else if (line.tooLong || (!line.partial && line.text.trim())) {
      skipped += 1;
      const about = line.text?.match(/"agentId":\s*"([\w-]+)"/)?.[1];
      if (about) unread.set(about, (unread.get(about) ?? 0) + 1);
    }
  }
  return { agents, unread, skipped };
}

/** Only a result that says so has an outcome. */
function readResult(result) {
  const said = isObject(result) ? result : {};
  const count = Array.isArray(said.findings) ? `${said.findings.length} ${said.findings.length === 1 ? 'finding' : 'findings'}` : null;
  const questions = Array.isArray(said.questions) ? said.questions.filter((q) => typeof q === 'string') : [];
  return {
    outcome: OUTCOMES.has(said.status) ? said.status : null,
    summary: clean(typeof result === 'string' ? result : [said.summary ?? count, ...questions].filter((v) => typeof v === 'string').join('\n'), 4000),
  };
}

/** Title and phases written in the script; the only place that names the phases to come. */
export async function readScript({ path }) {
  const meta = ((await readText(path)) ?? '').slice(0, 20_000);
  const list = meta.match(/\bphases:\s*\[([^\]]{0,5000})\]/)?.[1] ?? '';
  return {
    title: clean(meta.match(/\bname:\s*(['"`])(.{1,200}?)\1/)?.[2]),
    phases: [...list.matchAll(/\btitle:\s*(['"`])(.{1,200}?)\1/g)].map((m) => clean(m[2])).filter(Boolean),
  };
}

/** What is written when a run ends. Null when it cannot be read. */
export async function readEnd({ path }) {
  try {
    const run = JSON.parse(await readText(path, 32 * 1024 * 1024));
    const progress = (Array.isArray(run.workflowProgress) ? run.workflowProgress : []).filter((p) => isObject(p) && typeof p.agentId === 'string');
    const endedAt = run.startTime + run.durationMs;
    return {
      title: clean(run.workflowName),
      phases: (Array.isArray(run.phases) ? run.phases : []).map((p) => clean(p?.title)).filter(Boolean),
      status: ['completed', 'killed', 'failed'].includes(run.status) ? run.status : null,
      endedAt: Number.isFinite(endedAt) ? endedAt : null,
      atWork: new Set(progress.filter((p) => ['progress', 'start'].includes(p.state)).map((p) => p.agentId)),
      errors: new Map(progress.filter((p) => p.state === 'error').map((p) => [p.agentId, firstLine(p.error)])),
    };
  } catch {
    return null;
  }
}
