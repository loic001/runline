// The local server: this machine only, GET only, nothing without the cookie.

import { createServer } from 'node:http';
import { createBoard } from './board.js';
import { createDetail } from './detail.js';
import { createGuard, newToken } from './guard.js';
import { safe } from './safe.js';
import { createStream } from './stream.js';

const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'cross-origin-resource-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

/** Gives `{ address, invite, port, close }`. `address` holds the token; `invite()` gives one that works once. */
export async function serve({ adapters, ctx, title, files, port, anyPort = false, beat, ...pace }) {
  const board = createBoard(adapters, ctx, pace);
  const detail = createDetail(board, adapters, ctx);
  const stream = createStream(board, { now: ctx.now, title, beat });
  const token = newToken();
  let guard;

  const server = createServer(async (req, res) => {
    try {
      for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
      if (guard.opens(req)) return void res.writeHead(303, { location: `${guard.base}web/`, 'set-cookie': guard.cookie }).end();
      const refused = guard.refusal(req);
      if (refused) say(res.setHeader('connection', 'close'), refused.status, refused.why);
      else await answer(req, res);
    } catch {
      if (res.headersSent) res.destroy();
      else say(res, 502, 'The source could not be read.');
    }
  });

  async function answer(req, res) {
    const [path, query] = cut(req.url.slice(guard.base.length - 1), '?');
    const file = files.get(path);
    if (file) return void res.writeHead(200, { 'content-type': file.type }).end(file.body);
    if (path === '/api/stream') {
      if (stream.full()) return say(res, 503, 'Too many pages are open.');
      return stream.add(res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' }));
    }
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const found = await look(path, new URLSearchParams(query), gone.signal);
    if (!found) return say(res, 404, 'Not found.');
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(safe(found)));
  }

  function look(path, query, signal) {
    const parts = path.slice(1).split('/').map(decode);
    const [api, kind, id, what, entryId] = parts;
    const shape = [api, kind, parts.length, what].join(' ');
    if (shape === 'api agents 3 ') return detail.agent(id);
    if (shape === 'api attempts 4 activity') return detail.activity(id, { before: query.get('before'), signal });
    if (shape === 'api attempts 5 entries') return detail.entry(id, entryId, { signal });
    return null;
  }

  await listen(server, port).catch((error) => {
    if (!anyPort || error.code !== 'EADDRINUSE') throw error;
    return listen(server, 0);
  });
  const taken = server.address().port;
  guard = createGuard({ port: taken, token });

  return {
    port: taken,
    address: `http://127.0.0.1:${taken}/?token=${token}`,
    invite: () => `http://127.0.0.1:${taken}/?once=${guard.invite()}`,
    close() {
      board.close();
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

const say = (res, status, text) => {
  if (status === 405) res.setHeader('allow', 'GET');
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
};

const cut = (text, mark) => {
  const at = text.indexOf(mark);
  return at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at + 1)];
};

function decode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
}

const listen = (server, port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen({ port, host: '127.0.0.1' }, () => {
    server.off('error', reject);
    resolve();
  });
});
