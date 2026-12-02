// The pure core of `runline work`: no file, no network, no process, no clock.
// It is the only part of src/work that the page's code (src/server, src/web) may import.
export { distance, nearest } from './words.js';
export { SECRET_SHAPES, SECRET_MESSAGE, looksSecret, shown } from './secret.js';
export { parseYaml, toPlain } from './yaml.js';
export { UNITS } from './units.js';
export { formatProblem, open } from './shape.js';
export { WORK_FILE, WORK_SHAPES, WORK_DEFAULTS, readWork } from './work-file.js';
export { describeWork, describeFleet, describePlan, describeProblems } from './report.js';
export { projectName, workYaml, fleetYaml } from './init.js';
