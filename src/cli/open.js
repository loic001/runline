import { spawn } from 'node:child_process';

const COMMANDS = { darwin: ['open'], win32: ['rundll32', 'url.dll,FileProtocolHandler'] };

export function opener(platform, address) {
  const [command, ...args] = COMMANDS[platform] ?? ['xdg-open'];
  return [command, [...args, address]];
}

/** Best effort: the address is printed anyway. */
export function openBrowser(address) {
  const child = spawn(...opener(process.platform, address), { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}
