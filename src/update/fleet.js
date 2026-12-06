// Put the copy of this machine on each machine of the fleet: a tar stream into a fixed shell script
// that proves, renames and switches under that machine's $HOME/.runline, with that machine's node.
// The version is the name of a commit (12 hex digits); it and the node are the script's arguments, never its text.

import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { layout } from './install.js';

const NODE = /^(?:node|\/[A-Za-z0-9._/-]{0,500})$/;
const TIMEOUT = 5 * 60_000;

const NAME = /^[0-9a-f]{12}$/;

/** Fixed text. $1 is the commit's folder name, $2 the node of the machine. Prints that machine's $HOME last. */
export const SCRIPT = `set -e
R="$HOME/.runline"
V="$R/versions"
P="$V/$1.part"
mkdir -p "$V" "$R/bin"
rm -rf "$P" "$R/current.part"
trap 'rm -rf "$P" "$R/current.part"' EXIT
mkdir "$P"
tar -xf - -C "$P"
case "$(cat "$P/REVISION" 2>/dev/null)" in "$1"*) ;; *) echo "the copy sent is not $1" >&2; exit 1 ;; esac
RUNLINE_UPDATE_CHECK=off "$2" "$P/bin/runline.js" --version >/dev/null || { echo "$1 does not run with $2" >&2; exit 1; }
if [ -d "$V/$1" ]; then rm -rf "$P"; else mv "$P" "$V/$1"; fi
prev=$(readlink "$R/current" 2>/dev/null || true)
prev=\${prev##*/}
printf '#!/bin/sh\\nexec node "$HOME/.runline/current/bin/runline.js" "$@"\\n' > "$R/bin/runline.part"
chmod 755 "$R/bin/runline.part"
mv -f "$R/bin/runline.part" "$R/bin/runline"
ln -s "versions/$1" "$R/current.part"
"$2" -e 'require("fs").renameSync(process.argv[1], process.argv[2])' "$R/current.part" "$R/current"
keep="$1"
if [ -n "$prev" ] && [ "$prev" != "$1" ]; then keep="$keep $prev"; fi
case "$keep" in
  *" "*) ;;
  *) other=$(ls -t "$V" | grep -E '^[0-9a-f]{12}$' | grep -vxF "$1" | head -n 1 || true); keep="$keep $other" ;;
esac
for d in "$V"/*; do
  b="\${d##*/}"
  case " $keep " in *" $b "*) ;; *) rm -rf "$d" ;; esac
done
printf '%s\\n' "$HOME"
`;

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

/** `[program, args]` for spawn: the remote shell reads `sh -c '<script>' sh X node`. */
export function sshCommand(host, version) {
  const X = String(version);
  if (!NAME.test(X)) throw new Error(`${X.slice(0, 40)} is not the name of a commit (12 hex digits)`);
  const node = host.node ?? 'node';
  if (!NODE.test(node) || node.split('/').includes('..')) throw new Error(`${host.name}: node is node, or an absolute path to it`);
  return ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', host.ssh, 'sh', '-c', quoted(SCRIPT), 'sh', quoted(X), quoted(node)]];
}

const firstLine = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).at(-1)?.slice(0, 200) ?? '';

/** One machine. Gives `{ name, ok: true, home, line }` or `{ name, ok: false, error }`; never throws. */
export function updateHost(host, version, { home, start = spawn, env = process.env, timeoutMs = TIMEOUT }) {
  return new Promise((resolve) => {
    let program;
    let args;
    try {
      [program, args] = sshCommand(host, version);
    } catch (error) {
      return resolve({ name: host.name, ok: false, error: error.message });
    }
    const X = String(version);
    const spawned = [];
    const out = [];
    let err = '';
    let failed = null;
    let waiting = 2;
    let tarCode = null;
    let sshCode = null;
    let timer;
    const fail = (why) => {
      failed ??= why;
      for (const child of spawned) child.kill('SIGKILL');
    };
    const finish = () => {
      if (--waiting) return;
      clearTimeout(timer);
      if (failed) return resolve({ name: host.name, ok: false, error: failed });
      if (sshCode !== 0) return resolve({ name: host.name, ok: false, error: `${sshCode === 255 ? 'ssh failed' : `the update there failed (exit ${sshCode})`}: ${firstLine(err) || 'no reason given'}` });
      if (tarCode !== 0) return resolve({ name: host.name, ok: false, error: `could not pack ${X} (tar exit ${tarCode})` });
      const there = out.join('').split('\n').map((l) => l.trimEnd()).filter(Boolean).at(-1) ?? '';
      if (!/^\/[^\0]{0,500}$/.test(there)) return resolve({ name: host.name, ok: false, error: 'the machine did not say its home folder' });
      const line = join(there, '.runline/current/bin/runline.js');
      resolve({ name: host.name, ok: true, home: there, ...(host.runline !== line && { line }) });
    };
    try {
      const tar = start('tar', ['-C', join(layout(home).versions, X), '-cf', '-', '.'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, COPYFILE_DISABLE: '1' } });
      spawned.push(tar);
      const ssh = start(program, args, { stdio: ['pipe', 'pipe', 'pipe'], env });
      spawned.push(ssh);
      ssh.stdin.on('error', () => {});
      tar.stdout.pipe(ssh.stdin);
      tar.stderr.on('data', () => {});
      tar.on('error', () => { tarCode = -1; fail('tar cannot be started here'); finish(); });
      tar.on('close', (code) => { tarCode = code; finish(); });
      ssh.stdout.on('data', (part) => out.push(String(part)));
      ssh.stderr.on('data', (part) => { if (err.length < 4000) err += part; });
      ssh.on('error', (error) => { sshCode = -1; fail(error.code === 'ENOENT' ? 'ssh is not installed here' : 'ssh cannot be started'); finish(); });
      ssh.on('close', (code) => { sshCode = code; if (code !== 0) tar.kill('SIGKILL'); finish(); });
    } catch {
      for (const child of spawned) child.kill('SIGKILL');
      return resolve({ name: host.name, ok: false, error: 'ssh or tar cannot be started' });
    }
    timer = setTimeout(() => fail(`no end after ${Math.round(timeoutMs / 1000)} s`), timeoutMs);
  });
}

/**
 * Each machine with ssh, in order, one at a time; stops at the first that fails.
 * `onMachine` hears each result as it comes. Gives the results so far.
 */
export async function updateFleet({ hosts, version, home, start = spawn, env = process.env, timeoutMs = TIMEOUT, onMachine = () => {} }) {
  const results = [];
  for (const host of hosts.filter((h) => !h.local && h.ssh)) {
    const result = await updateHost(host, version, { home, start, env, timeoutMs });
    results.push(result);
    await onMachine(result);
    if (!result.ok) break;
  }
  return results;
}
