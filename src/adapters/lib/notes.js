const ITEM = /^[-*+]\s+(?:\[(.)\]\s*)?(\S.*)$/;
const CHOICES = /^\?\s+(.*)$/; // `? Yes | No | Later`, below its item

/**
 * What waits for a person, from a file written by hand: a list item or a heading
 * with a text below. Ticked items are answered. `unread` counts lines that belong to nothing.
 * Lines of an item that begin with `? ` give its choices, split by `|`: the note
 * then has `choices`, and only then.
 */
export function parseNotes(text) {
  const notes = [];
  let unread = 0;
  let open = null; // where the next lines go
  const flush = () => {
    const has = open && (open.lines.length || open.choices.length);
    if (open?.keep && (!open.heading || has)) {
      const note = { title: open.title, detail: open.lines.join('\n') || null };
      if (open.choices.length) note.choices = open.choices;
      notes.push(note);
    }
    open = null;
  };
  for (const line of text.replace(/<!--[^]*?(?:-->|$)/g, '').split(/\r?\n/)) {
    const heading = line.match(/^(#{1,6})\s+(\S.*?)\s*#*$/);
    const item = line.match(ITEM);
    if (heading) {
      flush();
      open = { heading: true, keep: heading[1].length > 1, title: heading[2], lines: [], choices: [] };
    } else if (item) {
      flush();
      open = { keep: !/x/i.test(item[1] ?? ''), title: item[2], lines: [], choices: [] };
    } else if (line.trim()) {
      const belongs = open && (open.heading ? open.keep : /^\s/.test(line));
      const choices = belongs && line.trim().match(CHOICES);
      if (choices) addChoices(open.choices, choices[1]);
      else if (belongs) open.lines.push(line.trim());
      else unread += 1;
    }
  }
  flush();
  return { notes, unread };
}

function addChoices(list, text) {
  for (const choice of text.split('|').map((c) => c.trim())) if (choice && !list.includes(choice)) list.push(choice);
}
