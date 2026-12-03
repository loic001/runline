// A real git repository in a temporary folder, with a bare remote beside it: what the attempt
// runner, the merger and the stage runner act on. Invented project only.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const ENV = { ...process.env, GIT_AUTHOR_NAME: 'maya', GIT_AUTHOR_EMAIL: 'maya@atlas.example', GIT_COMMITTER_NAME: 'maya', GIT_COMMITTER_EMAIL: 'maya@atlas.example', GIT_CONFIG_NOSYSTEM: '1', HOME: tmpdir() };

export function gitSync(cwd, ...args) {
  const got = spawnSync('git', ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd, env: ENV, encoding: 'utf8' });
  if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr}`);
  return got.stdout.trim();
}

/** The tasks.md of a change: `tasks(['1. Store', ['1.1 Make the table', true], ['1.2 Fill it', false]])`. */
export function tasksMd(groups) {
  return `# Tasks\n\n${groups.map(([heading, ...tasks]) => `## ${heading}\n\n${tasks.map(([title, done]) => `- [${done ? 'x' : ' '}] ${title}`).join('\n')}\n`).join('\n')}`;
}

/**
 * @param {{ files?: Record<string, string>, integration?: string }} [options]
 * @returns {{ folder: string, remote: string, integration: string, write: (files: Record<string, string>) => void, commit: (message: string, branch?: string) => string, head: (ref?: string) => string, git: (...args: string[]) => string }}
 */
export function fakeRepo({ files = {}, integration = 'integ/main' } = {}) {
  const top = mkdtempSync(join(tmpdir(), 'runline-repo-'));
  const remote = join(top, 'remote.git');
  const folder = join(top, 'atlas');
  gitSync(top, 'init', '--bare', '-q', remote);
  gitSync(top, 'clone', '-q', remote, folder);
  const write = (more) => {
    for (const [file, text] of Object.entries(more)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), text);
    }
  };
  const commit = (message, branch) => {
    if (branch) gitSync(folder, 'checkout', '-q', '-B', branch);
    gitSync(folder, 'add', '-A');
    gitSync(folder, 'commit', '-q', '--allow-empty', '-m', message);
    return gitSync(folder, 'rev-parse', 'HEAD');
  };
  write({ 'README.md': '# atlas\n', ...files });
  commit('atlas: first commit', 'main');
  gitSync(folder, 'push', '-q', 'origin', 'main');
  gitSync(folder, 'checkout', '-q', '-b', integration);
  gitSync(folder, 'push', '-q', 'origin', integration);
  return { folder, remote, integration, write, commit, head: (ref = 'HEAD') => gitSync(folder, 'rev-parse', ref), git: (...args) => gitSync(folder, ...args) };
}
