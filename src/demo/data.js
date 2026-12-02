// Invented work on an invented app. Times are minutes before the demo started.

export const runs = [
  { id: 'harbour', title: 'Harbour guide', from: 128, phases: ['Contract', 'Build', 'Assemble', 'Review', 'Release'] },
  { id: 'ferry', title: 'Ferry times', from: 236, to: 138, phases: ['Draft', 'Check'] },
];

// [agent, run, phase, lane, task, asked, attempts]
// attempt: [from, last sign, end]; a last sign of 0 is "now".
// end: done | partial | blocked | silent | { stopped: cause } | nothing
export const agents = [
  ['ferry draft', 'ferry', 'Draft', 'Timetable', null, 'Read the sample timetables and draft the import.', [[236, 201, 'done']]],
  ['ferry holidays', 'ferry', 'Draft', 'Timetable', null, 'Add holiday timetables to the import.', [[200, 188, { stopped: null }], [186, 170, 'done']]],
  ['ferry review', 'ferry', 'Check', 'Review', null, 'Review the import for missing stops.', [[168, 139, 'review']]],

  ['contract', 'harbour', 'Contract', 'Contract', 'tide-tables:1.1', 'Write the contract between the map and the tide service.', [[128, 109, 'done']]],
  ['tide store', 'harbour', 'Build', 'Tides', 'tide-tables:1.2', 'Store seven days of tides for every port.', [[108, 95, { stopped: 'stopped by a person' }], [88, 61, 'done']]],
  ['tide chart', 'harbour', 'Build', 'Tides', 'tide-tables:1.3', 'Draw the tide curve of one day.', [[60, 33, { stopped: null }], [30, 0, null]]],
  ['tide alerts', 'harbour', 'Build', 'Tides', 'tide-tables:1.4', 'Tell the user two hours before low water.', [[58, 47, 'blocked']]],
  ['map layers', 'harbour', 'Build', 'Map', 'harbour-map:1.1', 'Show berths, depth and services as layers.', [[107, 95, { stopped: 'stopped by a person' }], [89, 64, 'partial']]],
  ['map search', 'harbour', 'Build', 'Map', 'harbour-map:1.2', 'Find a berth by name or by length of boat.', [[62, 12, null]]],
  ['offline copy', 'harbour', 'Build', 'Map', 'harbour-map:1.3', 'Keep the last map for use without network.', [[100, 95, { stopped: 'stopped by a person' }]]],
  ['weather line', 'harbour', 'Build', 'Weather', null, 'Add one line of wind and waves per port.', [[106, 79, null]]],
  ['port names', 'harbour', 'Build', 'Weather', null, 'Propose one spelling for each port name.', [[57, 51, 'silent']]],
  ['assemble', 'harbour', 'Assemble', 'Assembly', 'harbour-map:2.1', 'Bring the finished parts together and run every test.', [[21, 0, null]]],
];

export const summaries = {
  done: 'All points are built. 24 tests pass.',
  partial: 'Depth and berths are shown. Services wait for the list of icons.',
  blocked: 'Cannot go on without a choice of sound and of hours.',
  silent: 'Here is the list of names.',
  review: 'The import is right, but three stops are not.',
};
// What else a result says.
export const sections = {
  partial: [{ title: 'Missing', text: 'Services: the list of icons is not there yet.' }, { title: 'Checks', text: 'npm test: 31 pass, 2 skipped' }],
  blocked: [{ title: 'Questions', text: 'Which sound?\nFrom what hour to what hour?' }],
  review: [{ title: 'Findings', text: 'important, src/ferry/import.js: Two stops of the night line are lost.\nminor, src/ferry/stops.js: A name is spelt in two ways.\nminor: The sample of July is not used.' }],
};
export const notes = { review: '3 findings, 1 to fix' };
export const doing = { 'tide chart': 'Run the chart tests', assemble: 'Read the test report' };
export const files = {
  'tide store': ['src/tides/store.js', 'test/tides/store.test.js'],
  'tide chart': ['src/tides/chart.js'],
  'map layers': ['src/map/layers.js', 'src/map/depth.js'],
  assemble: ['src/app.js'],
};
export const proof = 'result line of the journal';

// What an agent did, repeated along its time: [tool, title, input, output]
export const steps = [
  ['Read', 'Read the plan', 'docs/plan.md', 'Seven points, two open.'],
  ['Search', 'Find where ports are listed', 'listPorts', 'src/ports/list.js'],
  ['Edit', 'Write the first test', 'test/first.test.js', '12 lines added'],
  ['Shell', 'Run the tests', 'npm test', '24 passed, 0 failed'],
  ['Edit', 'Make the test pass', 'src/feature.js', '31 lines added'],
  ['Shell', 'Check the size of the page', 'npm run size', '48 kB'],
];

// The same without any description, as most tools leave it.
export const bareSteps = [
  [null, 'I look for how berths are listed.', null, 'I look for how berths are listed.\nThe map keeps them by port.'],
  ['Shell', 'grep berths.js', 'grep -n byName src/map/berths.js', '12: export function byName'],
  ['Shell', 'sed search.js', 'sed -n 1,40p src/map/search.js', 'export function search() {}'],
  ['Shell', 'npm test', 'npm test', '24 passed, 0 failed'],
  ['Shell', null, '(a && b) || c', 'fine'],
];
export const bare = ['map search'];

// [id, title, tasks]; task: [id, title, done in, open in, { ticked, began, blocked }]
export const plans = [
  ['tide-tables', 'Tide tables', [
    ['1.1', 'Contract of the tide service', ['main', 'tides', 'map'], [], { ticked: 109 }],
    ['1.2', 'Seven days of tides', ['main', 'tides'], ['map'], { ticked: 61 }],
    ['1.3', 'Tide curve', [], ['main', 'tides', 'map']],
    ['1.4', 'Low water alert', [], ['main', 'tides', 'map'], { blocked: 'needs a choice of sound and of hours' }],
    ['1.10', 'Spring tide colours', [], ['main', 'tides', 'map']],
  ]],
  ['harbour-map', 'Harbour map', [
    ['1.1', 'Layers', [], ['main', 'map']],
    ['1.2', 'Search', [], ['main', 'map']],
    ['1.3', 'Offline copy', [], ['main', 'map']],
    ['2.1', 'Assembly', [], ['main', 'map']],
  ]],
  ['ferry-times', 'Ferry times', [
    ['1.1', 'Import', ['main'], [], { began: 236, ticked: 201 }],
    ['1.2', 'Holidays', ['main'], [], { began: 200, ticked: 170 }],
    ['1.3', 'Review', ['main'], [], { began: 168, ticked: 139 }],
  ]],
];

export const needs = [
  ['alert-sound', 'Choose the sound and the hours of the low water alert', 'The agent stopped here. Two sounds are ready to hear.', 47, 'tide alerts'],
  ['icons', 'Send the list of icons for port services', null, 64, 'map layers'],
];

export const events = [
  ['c1', 'commit', 'Import the ferry timetables', 172, 'ferry', 'ferry holidays'],
  ['c2', 'commit', 'Contract of the tide service', 110, 'harbour', 'contract'],
  ['c3', 'commit', 'Store seven days of tides', 62, 'harbour', 'tide store'],
];
