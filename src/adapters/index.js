import { claudeAdapter } from './claude/index.js';
import { gitAdapter } from './git.js';
import { needsAdapter } from './needs.js';
import { openspecAdapter } from './openspec.js';
import { pstackAdapter } from './pstack.js';
import { superpowersAdapter } from './superpowers.js';
import { workAdapter } from './work.js';

/** The method plans are read from: pstack by default, Superpowers or both on request. */
export const PLANS = ['pstack', 'superpowers', 'all'];

/** One of each. They keep what they read between two reads: make them once. */
export function adapters({ plans = 'pstack' } = {}) {
  if (!PLANS.includes(plans)) throw new Error(`plans is ${PLANS.join(', ')}; not ${plans}`);
  return [
    openspecAdapter(), gitAdapter(), claudeAdapter(),
    ...(plans === 'superpowers' ? [] : [pstackAdapter()]),
    ...(plans === 'pstack' ? [] : [superpowersAdapter()]),
    workAdapter(), needsAdapter(),
  ];
}
