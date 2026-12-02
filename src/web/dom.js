// The few things that only the real page knows: sizes, focus, width of words.

import { attachGestures } from './gestures.js';

export function createDom({ onWidth }) {
  const widths = new Map();
  let act;
  let chart;
  let opener = null;
  let scroll = null; // where the page was when a list opened the drawer
  let pen;
  const bar = (id) => document.querySelector(`[data-bar="${CSS.escape(id)}"]`);
  const laneWidth = () => parseFloat(getComputedStyle(chart).getPropertyValue('--lane')) || 0;

  return {
    ready: (given) => { act = given; },
    chart(node) {
      chart = node;
      attachGestures(node, act);
      new ResizeObserver(() => onWidth(Math.round(node.clientWidth - laneWidth()))).observe(node);
    },
    laneWidth,
    measure(text) {
      if (!widths.has(text)) {
        pen ??= document.createElement('canvas').getContext('2d');
        pen.font = '12px "Helvetica Neue", Helvetica, Arial, sans-serif';
        if (widths.size > 5000) widths.clear();
        widths.set(text, pen.measureText(text).width + 1);
      }
      return widths.get(text);
    },
    search() {
      const field = document.getElementById('search');
      field?.focus();
      return Boolean(field);
    },
    /** A section of the board comes into view and takes the focus, for a screen reader. */
    jump(id) {
      const to = document.getElementById(id);
      if (!to) return;
      to.scrollIntoView({ block: 'start' });
      if (!to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1');
      to.focus({ preventScroll: true });
    },
    /** Once the board has its new width. */
    showBar: (id) => setTimeout(() => bar(id)?.scrollIntoView({ block: 'nearest' }), 150),
    remember(from) {
      opener = from ?? document.activeElement;
      scroll = opener?.closest('.chart') ? null : scrollY;
    },
    /** The page stays where it goes next. */
    forget() {
      opener = scroll = null;
    },
    /** Once the board has its width again. */
    restore() {
      const top = scroll;
      scroll = null;
      if (top !== null) setTimeout(() => scrollTo({ top, behavior: 'instant' }), 60);
    },
    focusMark(direction) {
      const all = [...document.querySelectorAll('[data-mark]')];
      const next = all[all.indexOf(document.activeElement) + (direction === 'right' ? 1 : -1)];
      next?.focus({ focusVisible: true });
      return true;
    },
    focusedBar: () => document.activeElement?.dataset?.bar ?? document.querySelector('.bar[aria-pressed="true"]')?.dataset.bar ?? null,
    focusBar(id) {
      bar(id)?.focus({ focusVisible: true });
      bar(id)?.scrollIntoView({ block: 'nearest' });
    },
    focusBack(id) {
      const from = opener?.isConnected && opener !== document.body ? opener : null;
      (id && !from?.matches?.('button:not(.bar)') ? bar(id) ?? from : from)?.focus({ preventScroll: true });
      opener = null;
    },
    focusDrawer() {
      const title = document.getElementById('drawer-title');
      title?.focus();
      return Boolean(title);
    },
  };
}
