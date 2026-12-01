import test from 'node:test';
import assert from 'node:assert/strict';
import { STATES } from '../../src/core/index.js';
import { LOOKS, agentLook, attemptLook, phaseLook, why, word } from '../../src/web/model/words.js';

const t = (state, reason, more) => ({ state, reason, cause: null, ...more });

test('a state keeps its name, and a result that says nothing is only ended', () => {
  for (const state of STATES) assert.equal(attemptLook(t(state, 'x')), state);
  assert.equal(attemptLook(t('unknown', 'no-outcome')), 'ended');
});

test('when the reading stopped, nobody is shown at work', () => {
  assert.equal(attemptLook(t('running', 'recent-sign'), true), 'unknown');
  assert.equal(attemptLook(t('quiet', 'no-recent-sign'), true), 'unknown');
  assert.equal(attemptLook(t('done', 'result'), true), 'done');
});

test('an agent is ended only when its last attempt is', () => {
  assert.equal(agentLook({ state: 'unknown' }, [t('cut', 'stopped'), t('unknown', 'no-outcome')]), 'ended');
  assert.equal(agentLook({ state: 'unknown' }, [t('unknown', 'no-outcome'), t('done', 'result')]), 'unknown');
  assert.equal(agentLook({ state: 'unknown' }, []), 'unknown');
  assert.equal(agentLook({ state: 'done' }, [t('done', 'result')]), 'done');
  assert.equal(agentLook({ state: 'running' }, [t('running', 'recent-sign')], true), 'unknown');
});

test('a phase whose agents ended without a claim is ended, never done', () => {
  assert.equal(phaseLook({ state: 'stopped' }, ['done', 'ended']), 'ended');
  assert.equal(phaseLook({ state: 'stopped' }, ['ended', 'cut']), 'stopped');
  assert.equal(phaseLook({ state: 'stopped' }, ['unknown']), 'stopped');
  assert.equal(phaseLook({ state: 'done' }, ['done']), 'done');
  assert.equal(phaseLook({ state: 'active' }, ['running']), 'active');
  assert.equal(phaseLook({ state: 'active' }, ['unknown']), 'stopped');
  assert.equal(phaseLook({ state: 'active' }, ['quiet', 'done']), 'quiet');
  assert.equal(phaseLook({ state: 'active' }, ['quiet', 'running']), 'active');
});

test('every look has a word, every reason a sentence', () => {
  assert.deepEqual(LOOKS.filter((l) => !word(l)), []);
  const reasons = ['result', 'stopped', 'restarted', 'recent-sign', 'no-recent-sign', 'long-silence', 'no-sign', 'clock', 'no-outcome', 'no-proof', 'unread-evidence', 'source-error'];
  for (const reason of reasons) assert.match(why(t('unknown', reason)), /^[A-Z].*\.$/, reason);
  assert.match(why(t('cut', 'stopped')), /cause unknown/i);
  assert.match(why(t('cut', 'stopped', { cause: 'stopped by a person' })), /Stopped by a person/i);
  assert.match(why(t('running', 'recent-sign'), true), /reading stopped/i);
});
