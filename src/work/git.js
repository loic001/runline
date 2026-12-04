// git for the acting half: one program, an argument list, no shell, no prompt, no pager.
// Gives what git said and its exit code; the caller decides what a failure means.
import { execFile } from 'node:child_process';

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {{ env?: Record<string, string>, timeoutMs?: number, input?: string }} [options]
 * @returns {Promise<{ code: number, out: string, err: string }>}
 */
export function git(cwd, args, { env = {}, timeoutMs = 120_000, input } = {}) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  return new Promise((resolve, reject) => {
    const child = execFile('git', ['--no-pager', '-c', 'core.fsmonitor=false', ...args], {
      cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
      env: { ...inherited, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', ...env },
    }, (error, out, err) => {
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ code: error ? error.code : 0, out: String(out), err: String(err) });
    });
    // A git that ends before it reads its input breaks the pipe; its exit code says why.
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}
