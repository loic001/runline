// A Ralph loop: the state file of the plugin, and the hand-written files in loop/.

import { join } from 'node:path';
import { fileInfo, readText } from './lib/files.js';
import { places } from './lib/places.js';
import { orElse, snapshot } from './lib/snapshot.js';
import { clean, opaque } from './lib/text.js';
import { toNeeds } from './needs.js';

const FILES = { state: ['.claude', 'ralph-loop.local.md'], progress: ['loop', 'PROGRESS.md'], blocked: ['loop', 'BLOCKED.md'] };
const at = (path, file) => join(path, ...FILES[file]);

function readState(text) {
  const [, head, prompt] = text.match(/^---\n([^]*?)\n---\n?([^]*)$/) ?? [];
  if (head === undefined) return null;
  const field = (name) => head.match(new RegExp(`^${name}:\\s*"?([^"\\n]*)"?$`, 'm'))?.[1] ?? '';
  const [iteration, max] = [field('iteration'), field('max_iterations')].map((v) => (/^\d+$/.test(v) ? Number(v) : null));
  const startedAt = Date.parse(field('started_at'));
  if (iteration === null || max === null || Number.isNaN(startedAt)) return null;
  return { startedAt, asked: clean(prompt, 4000), doing: `Iteration ${iteration}${max ? ` of ${max}` : ''}` };
}

export function ralphAdapter() {
  const self = { id: 'ralph', label: 'Ralph loop' };
  const attemptId = (path) => `ralph:t-${opaque(path)}`;
  return {
    ...self,
    detect: async (ctx) => {
      for (const { path } of await places(ctx)) {
        for (const file of Object.keys(FILES)) if (await orElse(ctx.signal, () => fileInfo(at(path, file)), () => true)) return true;
      }
      return false;
    },
    read: async (ctx) => {
      const out = { agents: [], attempts: [], needs: [] };
      let skipped = 0;
      for (const { path, place } of await places(ctx)) {
        const orUnread = (work) => orElse(ctx.signal, work, () => { skipped += 1; });
        await orUnread(async () => {
          const info = await fileInfo(at(path, 'state'));
          const state = info && readState((await readText(at(path, 'state'))) ?? '');
          if (state) {
            const agentId = `ralph:${opaque(path)}`;
            out.agents.push({ id: agentId, label: `Loop in ${clean(place, 200)}` });
            // The plugin writes the state file at each iteration.
            out.attempts.push({ id: attemptId(path), agentId, lastSignAt: info.mtimeMs, ...state });
          } else if (info) skipped += 1;
        });
        await orUnread(async () => {
          const { needs, unread } = toNeeds(self.id, (await readText(at(path, 'blocked'))) ?? '');
          out.needs.push(...needs.filter((n) => !out.needs.some((m) => m.id === n.id)));
          skipped += unread;
        });
      }
      return snapshot(self, ctx, skipped, out);
    },
    activity: async (ctx, id) => {
      const place = (await places(ctx)).find((p) => attemptId(p.path) === id);
      if (!place || !(await fileInfo(at(place.path, 'state')))) return null;
      const lines = ((await readText(at(place.path, 'progress'))) ?? '').split(/\r?\n/).filter((l) => /^[-*]\s+\S/.test(l));
      return lines.map((line, i) => ({ id: `ralph:line-${i + 1}`, title: clean(line.slice(1)) ?? 'No text' }));
    },
  };
}
