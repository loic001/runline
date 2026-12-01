/** Keep what is read in place while the list above it grows. Gives what to call after the change. */
export function holdPlace(scroller, selector) {
  if (!scroller || scroller.scrollTop === 0) return () => {};
  const top = scroller.getBoundingClientRect().top;
  const anchor = [...scroller.querySelectorAll(selector)].find((n) => n.getBoundingClientRect().bottom > top);
  if (!anchor) return () => {};
  const before = anchor.getBoundingClientRect().top;
  return () => {
    if (anchor.isConnected) scroller.scrollTop += anchor.getBoundingClientRect().top - before;
  };
}
