import { h } from '../lib/h.js';

const WIDTH = 320;

/** Where the words of a hover go, inside the window. */
export function tipPlace({ box, x }, { width, height }) {
  const left = Math.max(8, Math.min((x ?? box.left) - 12, width - WIDTH - 8));
  const above = box.bottom > height * 0.65;
  return { left: `${left}px`, top: `${above ? box.top - 8 : box.bottom + 8}px`, transform: above ? 'translateY(-100%)' : 'none' };
}

export const tip = ({ lines }) => lines.map((line, i) => h(i ? 'p' : 'b', { key: `${i}` }, line));
