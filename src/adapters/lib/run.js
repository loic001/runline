import { execFile } from 'node:child_process';

/** Output of a command, null when it is not installed. No shell, no prompt, no pager. */
export function run(command, args, { cwd, signal, env = {}, timeout = 15_000 }) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const options = {
    cwd, signal, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
    env: { ...inherited, LC_ALL: 'C', NO_COLOR: '1', ...env },
  };
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, options, (error, stdout, stderr) => {
      if (!error) resolve(stdout);
      else if (error.code === 'ENOENT') resolve(null);
      else reject(new Error(String(stderr).trim().split('\n')[0] || (error.killed ? `${command} took too long` : `${command} failed`)));
    });
    child.stdin?.end();
  });
}

/** Read commands only: no lock, no hook of the repository. */
export const git = (cwd, args, { signal, env } = {}) => run('git', ['--no-pager', '-c', 'core.fsmonitor=false', ...args], {
  cwd, signal, env: { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', ...env },
});
