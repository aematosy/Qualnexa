/** One line that `run.mts` reads, the same for the three tools. */
export function textSummary({ metrics }) {
  const time = metrics.http_req_duration.values;
  const requests = metrics.http_reqs.values;
  return `\nRESULT ${JSON.stringify({ requests: requests.count, perSecond: requests.rate, failed: metrics.http_req_failed.values.passes, median: time.med, p95: time["p(95)"], p99: time["p(99)"], max: time.max })}\n`;
}
