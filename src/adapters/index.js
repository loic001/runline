import { claudeAdapter } from './claude/index.js';
import { gitAdapter } from './git.js';
import { needsAdapter } from './needs.js';
import { openspecAdapter } from './openspec.js';
import { ralphAdapter } from './ralph.js';
import { superpowersAdapter } from './superpowers.js';
import { workAdapter } from './work.js';

/** One of each. They keep what they read between two reads: make them once. */
export const adapters = () => [openspecAdapter(), gitAdapter(), claudeAdapter(), superpowersAdapter(), ralphAdapter(), workAdapter(), needsAdapter()];
