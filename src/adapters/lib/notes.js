const ITEM = /^[-*+]\s+(?:\[(.)\]\s*)?(\S.*)$/;

/**
 * What waits for a person, from a file written by hand: a list item or a heading
 * with a text below. Ticked items are answered. `unread` counts lines that belong to nothing.
 */
export function parseNotes(text) {
  const notes = [];
  let unread = 0;
  let open = null; // where the next lines go
  const flush = () => {
    if (open?.keep && (!open.heading || open.lines.length)) notes.push({ title: open.title, detail: open.lines.join('\n') || null });
    open = null;
  };
  for (const line of text.replace(/<!--[^]*?(?:-->|$)/g, '').split(/\r?\n/)) {
    const heading = line.match(/^(#{1,6})\s+(\S.*?)\s*#*$/);
    const item = line.match(ITEM);
    if (heading) {
      flush();
      open = { heading: true, keep: heading[1].length > 1, title: heading[2], lines: [] };
    } else if (item) {
      flush();
      open = { keep: !/x/i.test(item[1] ?? ''), title: item[2], lines: [] };
    } else if (line.trim()) {
      const belongs = open && (open.heading ? open.keep : /^\s/.test(line));
      if (belongs) open.lines.push(line.trim());
      else unread += 1;
    }
  }
  flush();
  return { notes, unread };
}
