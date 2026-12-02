// The answers given on the page, in runline.answers.md. The server only appends
// to it; the needs adapter reads it back. One block per answer, the last one wins.
// A block names the question it answers, a hash of its words, not only its id:
// ids follow titles, and another question may take one.

export const ANSWERS_FILE = 'runline.answers.md';
export const HEADER = '# Answers\n\nWritten by runline, one block each time Apply is pressed. The last block of an item is its answer.\n';
export const MOST = 2000; // characters of free words

// C0, DEL, C1, line and paragraph separators, marks that turn the text around.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/** Why free words are refused, or null. */
export function freeTextProblem(text) {
  if (typeof text !== 'string' || !text.trim()) return 'Write an answer, or pick one.';
  if (text.length >= MOST) return `The answer is too long: under ${MOST} characters.`;
  if (CONTROL.test(text)) return 'The answer holds control characters or line breaks.';
  return null;
}

const oneLine = (text) => String(text).replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

/** `choice`: the text is one of the choices of the item, else it is free words. `question`: the hash of the need. */
export const answerBlock = ({ id, question, title, text, choice, at }) =>
  `\n## ${oneLine(title)}\n- id: ${id}\n- question: ${oneLine(question)}\n- ${choice ? 'choice' : 'answer'}: ${oneLine(text)}\n- at: ${new Date(at).toISOString()}\n`;

/** Gives `{ answers: Map(question -> { id, text, at }), unread }`; a block that misses a field is counted. */
export function readAnswers(text) {
  const answers = new Map();
  let unread = 0;
  let block = null;
  const flush = () => {
    if (!block) return;
    const at = Date.parse(block.at ?? '');
    const said = block.choice ?? block.answer;
    if (block.id && block.question && said && Number.isFinite(at)) answers.set(block.question, { id: block.id, text: said, at });
    else unread += 1;
    block = null;
  };
  for (const line of text.split(/\r?\n/)) {
    if (/^## /.test(line)) {
      flush();
      block = {};
    }
    const field = block && line.match(/^- (id|question|choice|answer|at): (.*)$/);
    if (field) block[field[1]] = field[2].trim();
  }
  flush();
  return { answers, unread };
}
