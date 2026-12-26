import http from "k6/http";
import { check, sleep } from "k6";
import { textSummary } from "./k6-summary.js";

// The same visit in the three tools: dashboard, history, one run, reports and projects.
const data = JSON.parse(open(__ENV.DATA));
const url = __ENV.URL;
const users = Number(__ENV.USERS);
const hold = `${__ENV.SECONDS}s`;

export const options = {
  scenarios: {
    people: { executor: "ramping-vus", exec: "visit", startVUs: 1, stages: [{ duration: "15s", target: users }, { duration: hold, target: users }], gracefulRampDown: "5s" },
    pipelines: { executor: "constant-arrival-rate", exec: "publish", rate: 1, timeUnit: "1s", duration: hold, startTime: "15s", preAllocatedVUs: 10, maxVUs: 50 },
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
};

function get(path, name) {
  const response = http.get(url + path, { headers: { Cookie: `qnx_session=${data.sessions[(__VU - 1) % data.sessions.length]}` }, tags: { name } });
  check(response, { [name]: (answer) => answer.status === 200 });
}
const think = () => sleep(1 + Math.random() * 2);

export function visit() {
  get("/api/auth/me", "session");
  get("/api/projects", "projects");
  get("/api/analytics/dashboard?days=30&tzOffsetMinutes=300", "dashboard");
  think();
  get("/api/executions?limit=25", "history");
  get("/api/executions/facets", "filters");
  think();
  get(`/api/executions/jobs/${data.runs[Math.floor(Math.random() * data.runs.length)]}`, "run");
  think();
  get("/api/analytics/reports?days=30&tzOffsetMinutes=300", "reports");
  think();
}

const report = '<testsuite name="load" tests="2" time="1"><testcase classname="load" name="one" time="0.5"/><testcase classname="load" name="two" time="0.5"/></testsuite>';
export function publish() {
  const token = data.tokens[Math.floor(Date.now() / 1000) % data.tokens.length];
  const response = http.post(`${url}/api/ingest/v1/executions`, { branch: "main", file: http.file(report, "junit.xml", "application/xml") }, { headers: { Authorization: `Bearer ${token}` }, tags: { name: "publish" } });
  check(response, { publish: (answer) => answer.status === 201 });
}

export const handleSummary = (summary) => ({ stdout: textSummary(summary) });
