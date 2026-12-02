// Several projects in one page: the sources, and what the page is told of them.

import { sep } from 'node:path';
import { needsAdapter } from '../adapters/needs.js';
import { projectAdapters, withProject } from './adapters.js';

export { PROJECTS_FILE, listStores, readProjects } from './config.js';

/**
 * The adapters of the projects read by `readProjects`. The needs of the folder runline
 * runs in stay the plain `needs` source, so that the page can answer them as before.
 */
export function projectSources({ projects }, root, make) {
  const inside = (folder) => root === folder || root.startsWith(`${folder}${sep}`);
  const own = projects.find((p) => p.folders.some(inside));
  const skip = (folder, adapter) => adapter.id === 'needs' && folder === root;
  return [...projectAdapters(projects, make, { skip }), withProject(needsAdapter(), own?.id ?? null)];
}

/** What the page is told: the projects, in order, and the people a task may wait for. */
export const projectsAbout = ({ projects, people }) => ({ list: projects.map(({ id, label }) => ({ id, label })), people });
