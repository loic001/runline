// The planner's pure parts (runline-runners, part R): the name of a change from a goal, the
// instructions of a `plan` attempt, and the checks of the change it wrote.

/** The longest name `runline work plan` makes from a goal. */
export const PLAN_NAME_MOST = 40;

/**
 * A change name from a goal: lower case words joined by dashes, PLAN_NAME_MOST characters at most,
 * of the shape `WORK_SHAPES.change`. 6.1.
 * @param {string} goal
 * @returns {string}
 */
export function planName(goal) {
  throw new Error(`not built: 6.1 (planName ${goal})`);
}

/**
 * The instructions file of a `plan` attempt: the six head lines (`kind: plan`), the goal, the house
 * rules of "Writing tasks.md" in docs/work.md, the agents and named checks work.yaml declares, and
 * the rules in our own words: groups run together by default, a group waits only to use what another
 * makes, each task proves its own work, a `## Owners` block in the design. 6.3.
 * @param {{ project: string, goal: string, change: string, agents: import('./types.js').AgentPlan, rules: string }} input
 * @returns {string}
 */
export function planInstructions(input) {
  throw new Error(`not built: 6.3 (planInstructions ${input?.change})`);
}

/**
 * The problems of a written change, each with its file and line: the tasks.md reader, its tags
 * against work.yaml, the neighbouring-lines rule; and the `owners` block its design proposes. 6.2.
 * @param {{ change: string, files: Record<string, string>, work: object }} input  files: by path under the change
 * @returns {{ problems: { file: string, line: number | null, message: string }[], owners: Record<string, string[]> | null }}
 */
export function planProblems(input) {
  throw new Error(`not built: 6.2 (planProblems ${input?.change})`);
}
