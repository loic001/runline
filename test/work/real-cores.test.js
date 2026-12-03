// The coordinator's tests on the fleet harness, run again with the real queue and pace in place
// of the fakes of test/work/fakes/cores.js: the fakes show a seam can be met, these show the real
// parts meet it in the coordinator.
process.env.RUNLINE_TEST_CORES = 'real';
await import('./coordinator.test.js');
await import('./seams.test.js');
await import('./status.test.js');
