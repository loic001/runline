// The stream of the server, and what is known of it.

export function connect({ Source, probe, later, onMessage, onStatus }) {
  let source;

  function open() {
    source?.close();
    const mine = (source = new Source('../api/stream'));
    for (const name of ['state', 'change', 'beat']) mine.addEventListener(name, (e) => mine === source && onMessage(name, JSON.parse(e.data)));
    mine.onerror = async () => {
      if (mine !== source) return;
      if (mine.readyState !== 2) return onStatus('lost'); // the browser tries again by itself
      const status = await probe();
      if (mine !== source) return;
      onStatus(status === 401 ? 'locked' : 'lost');
      later(open);
    };
  }

  open();
  return { again: open };
}
