"""The visit of perf/k6.js, for Locust."""
import json
import os
import random
import time

from locust import FastHttpUser, between, constant_throughput, events, task

with open(os.environ["DATA"], encoding="utf-8") as file:
    DATA = json.load(file)
REPORT = '<testsuite name="load" tests="2" time="1"><testcase classname="load" name="one" time="0.5"/><testcase classname="load" name="two" time="0.5"/></testsuite>'
sessions = iter(DATA["sessions"])


class Person(FastHttpUser):
    wait_time = between(1, 3)

    def on_start(self):
        self.headers = {"Cookie": f"qnx_session={next(sessions)}"}

    def get(self, path, name):
        self.client.get(path, name=name, headers=self.headers)

    @task
    def visit(self):
        self.get("/api/auth/me", "session")
        self.get("/api/projects", "projects")
        self.get("/api/analytics/dashboard?days=30&tzOffsetMinutes=300", "dashboard")
        self.wait()
        self.get("/api/executions?limit=25", "history")
        self.get("/api/executions/facets", "filters")
        self.wait()
        self.get(f"/api/executions/jobs/{random.choice(DATA['runs'])}", "run")
        self.wait()
        self.get("/api/analytics/reports?days=30&tzOffsetMinutes=300", "reports")


class Pipeline(FastHttpUser):
    fixed_count = 1
    wait_time = constant_throughput(1)

    @task
    def publish(self):
        body = "\r\n".join(["--load", 'Content-Disposition: form-data; name="branch"', "", "main", "--load",
                            'Content-Disposition: form-data; name="file"; filename="junit.xml"', "Content-Type: application/xml", "", REPORT, "--load--", ""])
        token = DATA["tokens"][int(time.time()) % len(DATA["tokens"])]
        self.client.post("/api/ingest/v1/executions", name="publish", data=body.encode(),
                         headers={"Authorization": f"Bearer {token}", "Content-Type": "multipart/form-data; boundary=load"})


@events.quitting.add_listener
def summary(environment, **_):
    total = environment.stats.total
    percentile = total.get_response_time_percentile
    print("RESULT " + json.dumps({"requests": total.num_requests, "perSecond": total.total_rps, "failed": total.num_failures, "median": total.median_response_time,
                                  "p95": percentile(0.95), "p99": percentile(0.99), "max": total.max_response_time}), flush=True)
