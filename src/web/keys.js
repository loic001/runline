// Keyboard. Only tells what is meant; `act` decides.

const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const PRESETS = { 1: 30 * 60_000, 2: 2 * 3_600_000, 3: null };

export function attachKeys(target, act) {
  target.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const typing = e.target.closest('input, textarea, select');
    if (e.key === 'Escape') return typing ? leave(e.target, act) : act.close();
    if (typing) return;
    const done = press(e, act);
    if (done) e.preventDefault();
  });
}

/** Escape empties the search; out of another field it only leaves it. */
const leave = (field, act) => (field.id === 'search' ? act.leaveSearch(field) : field.blur());

function press(e, act) {
  const arrow = ARROWS[e.key];
  const inDrawer = e.target.closest('#drawer');
  if (arrow && inDrawer) return (arrow === 'left' || arrow === 'right') && !e.target.closest('pre') && act.step(arrow === 'left' ? -1 : 1);
  if (arrow && e.target.closest('[data-mark]')) return (arrow === 'left' || arrow === 'right') && act.moveMark(arrow);
  if (arrow) return (e.target.closest('[data-bar]') || (e.target === document.body && arrow !== 'up' && arrow !== 'down')) && act.move(arrow);
  if (e.key in PRESETS) return act.preset(PRESETS[e.key]);
  if (e.key === '/') return act.search();
  if (e.key === 'f') return act.follow();
  if (e.key === 'm') return act.cycleMachine();
  if (e.key === '+' || e.key === '=') return act.zoom(1 / 1.6);
  if (e.key === '-') return act.zoom(1.6);
  return false;
}
