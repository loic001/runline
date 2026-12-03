// Runs one contract against every implementation of a seam: the fake always, the real part as
// soon as it is built. A part still a skeleton throws `not built: <task>`; its run is skipped
// with that task named, so `npm test` stays green while the builders fill the parts in.
import test from 'node:test';

const unbuilt = (error) => /^not built: /.test(error?.message ?? '');

/**
 * @param {string} name
 * @param {[label: string, load: () => unknown | Promise<unknown>][]} implementations
 * @param {(impl: any, t: import('node:test').TestContext) => unknown} body
 */
export function contract(name, implementations, body) {
  for (const [label, load] of implementations) {
    test(`${name} (${label})`, async (t) => {
      try {
        await body(await load(), t);
      } catch (error) {
        if (unbuilt(error)) return t.skip(error.message);
        throw error;
      }
    });
  }
}

/** Freezes a value and all it holds, so a part that changes its input throws. */
export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

export const SHA = (c) => c.repeat(40);
