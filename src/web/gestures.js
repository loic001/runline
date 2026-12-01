// Pointer and wheel on the chart. Only tells what is meant; `act` decides.

const CLICK = 6; // pixels: less is a click

export function attachGestures(chart, act) {
  let drag = null;
  const inside = (e) => e.clientX - chart.getBoundingClientRect().left - act.laneWidth();

  chart.addEventListener('wheel', (e) => {
    const sideways = e.shiftKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
    if (!e.ctrlKey && !sideways) return;
    e.preventDefault();
    if (e.ctrlKey) act.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.01), inside(e));
    else act.panBy(sideways);
  }, { passive: false });

  chart.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || inside(e) < 0 || e.target.closest('button')) return;
    drag = { id: e.pointerId, touch: e.pointerType === 'touch', start: inside(e), last: inside(e) };
    if (!drag.touch) e.preventDefault();
    chart.setPointerCapture(e.pointerId);
  });
  chart.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    const x = inside(e);
    if (drag.touch) act.panBy(drag.last - x);
    else act.pick(Math.abs(x - drag.start) > CLICK ? { a: drag.start, b: Math.max(0, x) } : null);
    drag.last = x;
  });
  const end = (e, keep) => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.touch) act.pickEnd(keep);
    drag = null;
  };
  chart.addEventListener('pointerup', (e) => end(e, true));
  chart.addEventListener('pointercancel', (e) => end(e, false));
}
