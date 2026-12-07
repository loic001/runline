// Alerts to a person: a project stalled, a machine silent, a coordinator that does not answer. One short
// text POSTed to RUNLINE_ALERT_URL (an ntfy topic, or any URL that takes a text body and a Title header),
// when a problem starts, again every 6 hours while it lasts, and once when it ends. Without the URL,
// nothing is sent. A failed post is said in the log and never stops runline.

export const ALERT_AGAIN_MS = 6 * 60 * 60_000;

async function post(url, title, text) {
  const res = await fetch(url, { method: 'POST', body: text, headers: { Title: title, Tags: 'runline' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
}

/**
 * `{ bad(key, title, text), good(key, title, text) }`: `bad` alerts once and again after `again`; `good`
 * says the end of a problem that was alerted. `send(title, text)` is replaced by the tests.
 */
export function createAlerts({ url = process.env.RUNLINE_ALERT_URL, now = Date.now, say = () => {}, again = ALERT_AGAIN_MS, send = null } = {}) {
  const deliver = send ?? (url ? (title, text) => post(url, title, text) : null);
  const open = new Map(); // key -> when it was last sent
  const out = (title, text) => {
    if (!deliver) return;
    Promise.resolve().then(() => deliver(title, text)).catch((error) => say(`the alert could not be sent: ${String(error?.message ?? error).slice(0, 200)}`));
  };
  return {
    bad(key, title, text) {
      const last = open.get(key);
      if (last !== undefined && now() - last < again) return;
      open.set(key, now());
      out(title, text);
    },
    good(key, title, text) {
      if (!open.has(key)) return;
      open.delete(key);
      out(title, text);
    },
  };
}
