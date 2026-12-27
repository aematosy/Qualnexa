import type { AnalystSkill } from "./skill.js";

/** How to work, whatever the tool of the project is. */
export const ROOT_CAUSE: AnalystSkill = {
  id: "root-cause",
  title: "Cause of a failure",
  description: "Find why a test failed and who should fix it.",
  kind: "TASK",
  instructions: `1. Start from the first error in time, not the last one: later failures are often its consequence.
2. Group failures with the same message or the same missing element, host or credential: they usually have one cause. Say so instead of repeating it.
3. Decide with evidence, in this order: did the run get to execute tests at all; was the target reachable; did the test get valid data and session; did the application answer wrongly; is the test itself outdated.
4. Look at the history. It always passed and now fails: something changed (application, environment, data or test). It never passed: suspect the test or its setup. It alternates: suspect instability.
5. When the message is not enough, read the source of the test, then the log around the failure. Stop when one more look would not change the conclusion.
6. The confidence follows the evidence: above 0.8 only when a message, a log line or the code shows the cause directly; under 0.5 when it is a guess, and then say what would confirm it.
7. The fix says what to change and where. Never suggest just a longer wait or a retry without explaining why it is slow or unstable.`,
};

export const UNSTABLE_TEST: AnalystSkill = {
  id: "unstable-test",
  title: "Unstable tests",
  description: "A test that passes and fails without changes in the code.",
  kind: "TASK",
  instructions: `- Read the timeline. Failures in a row point to a real change, not to instability. Isolated failures between passes point to instability.
- Compare the messages of the failures: always the same one suggests one race or one dependency; different ones suggest the environment or shared state.
- Compare durations: failures near a round number of seconds are timeouts.
- Check whether it only fails in one environment or branch, or only when the whole suite runs (order, shared data or accounts, parallel runs).
- In the source look for fixed sleeps, current dates, random data, fixed ids or users, dependence on another test and calls to outside services.
- Propose making the test deterministic. Quarantine only when it hides real failures and the fix is not immediate.`,
};

export const LAST_GOOD_RUN: AnalystSkill = {
  id: "last-good-run",
  title: "What changed since the last good run",
  description: "Compare a failed run with the last one that passed, to find the change that broke it.",
  kind: "TASK",
  instructions: `- Use the comparison that you were given, or compare_with_last_passed. Look first at what is different: environment, branch, commit, command and tests that did not exist.
- Tests that passed there and fail now are the regression. Tests that were not in the good run are not a regression.
- With the same commit and another environment, suspect configuration, data or access. With another commit, name it and say what the failing tests cover.
- Much longer or shorter durations are evidence: a run that ends too soon did not start correctly; a much slower one suggests a slow or saturated target.
- If there is no good run, say it: the project has never passed here, so the setup is the first suspect.`,
};

export const RUN_WITHOUT_TESTS: AnalystSkill = {
  id: "run-without-tests",
  title: "Runs that ended before the tests",
  description: "The run ended with an error, a timeout or without results: build, dependencies, runtime or configuration.",
  kind: "TASK",
  instructions: `- Nothing here says that the application is wrong: use INFRASTRUCTURE or ENVIRONMENT unless a test really ran.
- Read the log from the first error. In Maven and Gradle the useful line is before "BUILD FAILURE" or "What went wrong"; in npm it is before "npm ERR!".
- "Unsupported class file major version", "invalid target release" or "release version not supported": the Java version does not match the project.
- "command not found", "Cannot find module", "No module named": a dependency or tool is missing, or the install step failed.
- "PKIX path building failed" or "self signed certificate": a proxy or certificate, not a wrong test.
- "Could not resolve", ENOTFOUND, ECONNREFUSED, 407: network, private repository or proxy.
- A missing variable or file such as .env: name it exactly, never its value.
- Zero tests: the filter, tag or path selected nothing, or the runner does not find classes with that name.
- Timeout: say what it was doing in the last lines.`,
};

export const QUALITY_SUMMARY: AnalystSkill = {
  id: "quality-summary",
  title: "Quality summary",
  description: "Explain how a period went to people who decide whether to release.",
  kind: "TASK",
  instructions: `- Lead with the answer: is quality better, equal or worse than before, and is something blocking.
- Compare with the previous period only when it has enough runs. With few runs, say that the numbers are weak.
- Separate failures of the product from those of tests and environment: only the first are a risk for the user.
- One project that fails always can hide the others: name it apart.
- Each recommendation has one action, on one project or test, and what improves with it.`,
};

export const TASK_SKILLS = [ROOT_CAUSE, UNSTABLE_TEST, LAST_GOOD_RUN, RUN_WITHOUT_TESTS, QUALITY_SUMMARY];
