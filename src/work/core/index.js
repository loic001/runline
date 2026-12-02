// The pure core of `runline work`: no file, no network, no process, no clock.
// It is the only part of src/work that the page's code (src/server, src/web) may import.
export { distance, nearest } from './words.js';
export { SECRET_SHAPES, SECRET_MESSAGE, looksSecret, shown } from './secret.js';
export { parseYaml, toPlain } from './yaml.js';
