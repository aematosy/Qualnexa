/** What each read-only tool does, for people. */
export const DOING: Record<string, [doing: string, done: string]> = {
  list_projects: ["Looking at the projects", "Projects"],
  quality_overview: ["Reading the quality figures", "Quality figures"],
  list_executions: ["Looking at the runs", "Runs"],
  get_execution: ["Reading the run", "Run"],
  get_test_history: ["Reading the history of the test", "History of a test"],
  get_test_source: ["Reading the code of the test", "Code of a test"],
  get_execution_logs: ["Reading the log", "Log"],
  search_failures: ["Searching the failures", "Failures"],
  compare_runs: ["Comparing the two runs", "Comparison of runs"],
  find_flaky_tests: ["Looking for unstable tests", "Unstable tests"],
  find_slow_tests: ["Looking for slow tests", "Slow tests"],
  open_skill: ["Opening a skill", "Skill"],
  compare_with_last_passed: ["Comparing with the last good run", "Last good run"],
  get_ai_triage: ["Reading the saved analysis", "Saved analysis"],
};
