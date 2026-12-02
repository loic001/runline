// Where Claude Code keeps agents: projects/<folder>/<session>/subagents[/workflows/<run>].

import { join } from 'node:path';
import { fileInfo, files, folders } from '../lib/files.js';
import { inTurns } from '../lib/snapshot.js';

export const projectName = (path) => path.replace(/[^A-Za-z0-9]/g, '-');
export const projectsOf = ({ home }) => join(home, '.claude', 'projects');

/**
 * Every group of agents with a sign after `since`: workflows, and the other agents
 * of a session. `onFault` is told the project of a session that cannot be read.
 */
export async function findGroups(ctx, since, onFault) {
  const top = projectsOf(ctx);
  const orFault = async (project, work) => {
    try {
      return await work();
    } catch {
      ctx.signal?.throwIfAborted();
      onFault(project);
      return [];
    }
  };
  const projects = await folders(top);
  const sessions = (await inTurns(projects, (project) => orFault(project, async () => (await folders(join(top, project))).map((session) => ({ project, session }))), 8)).flat();
  const nested = (await inTurns(sessions, (s) => orFault(s.project, () => groupsOf(top, s, since, ctx.signal)), 8)).flat();
  const alone = (await inTurns(projects, (project) => orFault(project, () => sessionsAlone(top, project, since)), 8)).flat();
  return [...nested, ...alone];
}

/** Sessions run on their own (claude -p, a lane runner): each is one agent of its own group. */
async function sessionsAlone(top, project, since) {
  const folder = join(top, project);
  const names = (await files(folder)).map((name) => name.match(/^([0-9a-f-]{36})\.jsonl$/)).filter(Boolean);
  const found = await inTurns(names, async ([name, id]) => ({ id, info: await fileInfo(join(folder, name)) }));
  return found
    .filter((s) => s.info && s.info.mtimeMs >= since)
    .map((s) => ({ project, session: s.id, alone: true, agents: [{ agentId: s.id, info: s.info, meta: join(folder, `${s.id}.meta.json`) }] }));
}

async function groupsOf(top, { project, session }, since, signal) {
  signal?.throwIfAborted();
  const folder = join(top, project, session);
  const agentsFolder = join(folder, 'subagents');
  const groups = [];
  const agents = await agentsIn(agentsFolder, since);
  if (agents.length) groups.push({ project, session, agents });
  for (const name of await folders(join(agentsFolder, 'workflows'))) {
    const path = join(agentsFolder, 'workflows', name);
    const journal = await fileInfo(join(path, 'journal.jsonl'));
    if (!journal || journal.mtimeMs < since) continue;
    groups.push({ project, session, name, journal, agents: await agentsIn(path, 0), end: join(folder, 'workflows', `${name}.json`), scripts: join(folder, 'workflows', 'scripts') });
  }
  return groups;
}

async function agentsIn(folder, since) {
  const names = (await files(folder)).map((name) => name.match(/^agent-([\w-]+)\.jsonl$/)).filter(Boolean);
  const found = await inTurns(names, async ([name, agentId]) => ({ agentId, info: await fileInfo(join(folder, name)), meta: join(folder, `agent-${agentId}.meta.json`) }));
  return found.filter((a) => a.info && a.info.mtimeMs >= since);
}

export const scriptOf = async ({ scripts, name }) => {
  const script = (await files(scripts)).find((f) => f.endsWith(`-${name}.js`));
  return script ? fileInfo(join(scripts, script)) : null;
};
