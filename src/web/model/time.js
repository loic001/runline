// Times as people read them, on a 24 hour clock.

const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;
const two = (n) => String(n).padStart(2, '0');

export function clock(t, seconds = false) {
  const d = new Date(t);
  return [d.getHours(), d.getMinutes(), ...(seconds ? [d.getSeconds()] : [])].map(two).join(':');
}

export const day = (t) => new Date(t).toLocaleDateString('en', { day: 'numeric', month: 'short' });

/** The time, with its day when it is not today. */
export function when(t, now) {
  if (t === null) return 'time unknown';
  const same = new Date(t).toDateString() === new Date(now).toDateString();
  return same ? clock(t, true) : `${day(t)} ${clock(t, true)}`;
}

export function span(ms) {
  if (ms < M) return `${Math.max(0, Math.floor(ms / S))} s`;
  if (ms < H) return `${Math.floor(ms / M)} min`;
  const [big, small, one, other] = ms < D ? [H, M, 'h', 'min'] : [D, H, 'd', 'h'];
  const rest = Math.floor((ms % big) / small);
  return `${Math.floor(ms / big)} ${one}${rest ? ` ${rest} ${other}` : ''}`;
}

const STEPS = [5 * S, 15 * S, 30 * S, M, 2 * M, 5 * M, 10 * M, 15 * M, 30 * M, H, 2 * H, 3 * H, 6 * H, 12 * H, D, 2 * D, 7 * D, 14 * D, 30 * D];
const ROOM = 100; // pixels between two labels, fewer on a small screen

export function ticks(from, to, width) {
  if (!(to > from)) return [];
  const most = Math.max(1, width / (width < 500 ? 66 : ROOM));
  const step = STEPS.find((s) => (to - from) / s <= most) ?? STEPS.at(-1);
  // Local midnight is the origin, so that round hours are round here too.
  const origin = new Date(from).setHours(0, 0, 0, 0);
  const list = [];
  for (let t = origin + Math.ceil((from - origin) / step) * step; t <= to; t += step) {
    const at = step < D ? t : new Date(t + H).setHours(0, 0, 0, 0); // a day may have 23 or 25 hours
    if (at >= from && at <= to) list.push({ at, label: label(at, step) });
  }
  return list;
}

function label(t, step) {
  const midnight = new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0 && new Date(t).getSeconds() === 0;
  return midnight ? day(t) : clock(t, step < M);
}
