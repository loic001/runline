// The pure core of `runline work`: no file, no network, no process, no clock.
// It is the only part of src/work that the page's code (src/server, src/web) may import.
export { distance, nearest } from './words.js';
export { SECRET_SHAPES, SECRET_ADDRESS, SECRET_ALONE, CONTROL, UNSEEN, ODD_EDGE, SECRET_MESSAGE, looksSecret, hasControl, printable, shown } from './secret.js';
export { MAX_FILE, parseYaml, toPlain } from './yaml.js';
export { UNITS } from './units.js';
export { MAX_WORDS, MAX_KEY, formatProblem, named, open } from './shape.js';
export { WORK_FILE, WORK_SHAPES, WORK_DEFAULTS, readWork, sameFolder } from './work-file.js';
export { describeWork, describeFleet, describePlan, describeProblems } from './report.js';
export { projectName, yamlWord, workYaml, fleetYaml } from './init.js';
