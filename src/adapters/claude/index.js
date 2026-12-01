// Claude Code agents: workflow journals and agent transcripts of the last days.

import { stat } from 'node:fs/promises';
import { fileInfo, readText } from '../lib/files.js';
import { memo } from '../lib/memo.js';
import { places } from '../lib/places.js';
import { inTurns, snapshot } from '../lib/snapshot.js';
import { clean, opaque } from '../lib/text.js';
import { findGroups, projectName, projectsOf, scriptOf } from './find.js';
import { readEnd, readJournal, readScript } from './run.js';
import { readActivity, readHead, readOpened, readTail } from './transcript.js';

const RECENT = 7 * 24 * 3600_000;
const SETTLE = 15_000;
const PROOF = 'run journal';

export function claudeAdapter() {
  const self = { id: 'claude', label: 'Claude Code' };
  const kept = { heads: memo(), tails: memo(), journals: memo(), others: memo() };
  const heads = new Map(); // a head never changes once it is whole
  let known = new Map(); // attempt id -> its transcript, for activity and entry

  async function head(agent, signal) {
    const key = `${agent.info.path}.${agent.info.ino}`;
    if (heads.has(key)) return heads.get(key);
    const read = await kept.heads.get(agent.info, (info) => readHead(info, signal));
    if (read.whole) heads.set(key, read);
    return read;
  }

  /** The groups of this folder: started here, or with an agent that works here. */
  async function groupsHere(ctx) {
    const paths = (await places(ctx)).map((p) => p.path);
    const names = new Set(paths.map(projectName));
    const inside = (cwd) => cwd !== null && paths.some((p) => cwd === p || cwd.startsWith(p.endsWith('/') ? p : `${p}/`));
    const groups = await findGroups(ctx, ctx.now() - RECENT);
    const here = await inTurns(groups, async (group) => {
      if (names.has(group.project)) return group;
      const works = await inTurns(group.agents, async (a) => inside((await head(a, ctx.signal)).cwd));
      if (!works.includes(true)) return null;
      return group.name ? group : { ...group, agents: group.agents.filter((_, i) => works[i]) };
    });
    return here.filter(Boolean);
  }

  async function readTranscript(agent, signal) {
    if (!agent) return null;
    const { cwd, startedAt, asked } = await head(agent, signal);
    return { cwd, startedAt, asked, ...(await kept.tails.get(agent.info, (info) => readTail(info, cwd, signal))) };
  }

  async function description(agent) {
    const info = agent && (await fileInfo(agent.meta));
    if (!info) return null;
    return kept.others.get(info, async () => {
      try {
        return clean(JSON.parse(await readText(info.path)).description);
      } catch {
        return null;
      }
    });
  }

  async function readWorkflow(ctx, group, out) {
    const runId = `claude:${opaque(group.project, group.session, group.name)}`;
    const journal = await kept.journals.get(group.journal, (info) => readJournal(info, ctx.signal));
    const [endInfo, script] = [await fileInfo(group.end), await scriptOf(group)];
    const told = endInfo && (await kept.others.get(endInfo, readEnd));
    const planned = script && (await kept.others.get(script, readScript));
    out.skipped += journal.skipped + (endInfo && !told ? 1 : 0);

    const byId = new Map(group.agents.map((a) => [a.agentId, a]));
    const ids = [...new Set([...journal.agents.keys(), ...byId.keys()])];
    const read = await inTurns(ids, async (id) => ({ id, agent: byId.get(id), entry: journal.agents.get(id), transcript: await readTranscript(byId.get(id), ctx.signal) }));

    // A run file is the end only if nobody worked after it: a run can be resumed.
    const lastSign = Math.max(...read.map((r) => r.transcript?.lastSignAt ?? 0));
    const over = told?.status && told.endedAt !== null && lastSign - told.endedAt <= SETTLE ? told : null;
    const titles = unique([...(told?.phases.length ? told.phases : planned?.phases ?? []), ...read.map((r) => r.entry?.phase)]);
    out.runs.push({
      id: runId, title: told?.title ?? planned?.title ?? 'Workflow', endedAt: over?.endedAt ?? null,
      phases: titles.map((title) => ({ id: opaque(title), title })),
    });

    const last = new Map(); // a key started again is a new try of the same agent
    for (const { id, agent, entry, transcript } of read) {
      const agentId = `claude:${opaque(runId, entry?.key ?? id)}`;
      const label = entry?.label ?? (await description(agent)) ?? 'Agent';
      if (!last.has(agentId)) out.agents.push({ id: agentId, label, runId, phaseId: entry?.phase ? opaque(entry.phase) : null });
      const end = endOf(id, entry, transcript, over);
      add(out, { id: `${agentId}.${opaque(id)}`, agentId, unread: journal.unread.get(id) ?? 0, evidence: end ? [end] : [] }, transcript, agent);
      last.set(agentId, { agentId, label, end });
    }
    for (const { agentId, label, end } of last.values()) {
      if (end?.outcome === 'blocked') out.needs.push({ id: `${agentId}.need`, title: clean(`${label} is blocked`), detail: end.summary, since: end.at, agentId });
    }
  }

  /** The journal first, then what the run file or the transcript recorded as a stop. */
  function endOf(id, entry, transcript, over) {
    const seen = transcript?.end ?? null;
    if (entry?.end?.kind === 'result') {
      const at = seen?.kind === 'result' ? seen.at : null;
      return { kind: 'result', at, outcome: entry.end.outcome, proof: PROOF, summary: entry.end.summary ?? seen?.text ?? null };
    }
    const cause = over?.errors.get(id) ?? (seen?.kind === 'stopped' ? seen.cause : null);
    if (entry?.end) return { kind: 'stopped', at: transcript?.lastSignAt ?? null, cause };
    if (seen?.kind === 'stopped') return { kind: 'stopped', at: seen.at, cause };
    if (over && over.status !== 'completed' && over.atWork.has(id)) return { kind: 'stopped', at: over.endedAt, cause: `the run was ${over.status}` };
    return null;
  }

  async function readSession(ctx, group, out) {
    const runId = `claude:${opaque(group.project, group.session)}`;
    out.runs.push({ id: runId, title: `Session ${clean(group.session.slice(0, 8)) ?? ''}`.trim() });
    for (const agent of group.agents) {
      const transcript = await readTranscript(agent, ctx.signal);
      const agentId = `claude:${opaque(runId, agent.agentId)}`;
      out.agents.push({ id: agentId, label: (await description(agent)) ?? 'Agent', runId });
      const { end } = transcript;
      const evidence = !end ? [] : [end.kind === 'stopped' ? end : { kind: 'result', at: end.at, summary: end.text }];
      add(out, { id: `${agentId}.1`, agentId, evidence }, transcript, agent);
    }
  }

  function add(out, attempt, transcript, agent) {
    const { startedAt = null, lastSignAt = null, asked = null, files = [], skipped = 0, doing = null, cwd = null } = transcript ?? {};
    out.attempts.push({ ...attempt, startedAt, lastSignAt, asked, files, doing: attempt.evidence.length ? null : doing });
    out.skipped += skipped;
    out.known.set(attempt.id, { path: agent?.info.path ?? null, cwd });
  }

  return {
    ...self,
    detect: async (ctx) => {
      if (!(await stat(projectsOf(ctx)).catch(() => null))) return false;
      return (await groupsHere(ctx)).length > 0;
    },
    read: async (ctx) => {
      const out = { runs: [], agents: [], attempts: [], needs: [], skipped: 0, known: new Map() };
      for (const group of await groupsHere(ctx)) await (group.name ? readWorkflow : readSession)(ctx, group, out);
      for (const m of Object.values(kept)) m.turn();
      known = out.known;
      const { runs, agents, attempts, needs } = out;
      return snapshot(self, ctx, out.skipped, { runs, agents, attempts, needs });
    },
    activity: async (ctx, attemptId) => {
      const found = known.get(attemptId);
      if (!found) return null;
      const info = found.path && (await fileInfo(found.path));
      return info ? readActivity(info, found.cwd, ctx.signal) : [];
    },
    entry: async (ctx, attemptId, entryId) => {
      const found = known.get(attemptId);
      const info = found?.path && (await fileInfo(found.path));
      return info ? readOpened(info, entryId, ctx.signal) : null;
    },
  };
}

const unique = (list) => [...new Set(list.filter(Boolean))];
