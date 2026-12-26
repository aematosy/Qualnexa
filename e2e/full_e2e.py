"""Full end-to-end test of Qualnexa against a running backend (real projects, real processes).

Usage:
  python3 -I e2e/full_e2e.py <base_url> [section,...]
Sections: register, karate, serenity, playwright, pytest, explorer, config, lifecycle, ingest, compare, accounts, notifications, read

The API needs a session. On a new backend the script creates the first
(ADMIN) account and activates it through the local dev mailbox, with a
random password; on an existing one set QUALNEXA_E2E_ADMIN_EMAIL and
QUALNEXA_E2E_ADMIN_PASSWORD.

The notifications section needs a local HTTPS receiver for the webhooks:
QUALNEXA_E2E_TLS_CERT / QUALNEXA_E2E_TLS_KEY (self-signed for 127.0.0.1),
and the backend started with NODE_EXTRA_CA_CERTS=<cert> and
QUALNEXA_NOTIFICATIONS_ALLOW_ANY_HOST=true. Without them it is skipped.

Projects (override with environment variables):
  QUALNEXA_E2E_KARATE    Karate_v2_demo checkout
  QUALNEXA_E2E_SERENITY  serenity-screenplay checkout
  QUALNEXA_E2E_JDK21 / QUALNEXA_E2E_JDK17  JDK homes for the configuration checks
The Playwright and Pytest demos come from this repository's examples/.
Use a throwaway backend (PORT and QUALNEXA_DATA_DIR): the run registers projects,
changes their execution preferences and leaves executions behind.
"""
import http.cookiejar
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = sys.argv[1]
EXAMPLES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "examples")
ONLY = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None
KARATE = os.environ.get("QUALNEXA_E2E_KARATE", "/Volumes/MASSACRE/PROYECTOS_AUTOMATION/Karate_v2_demo")
SERENITY = os.environ.get("QUALNEXA_E2E_SERENITY", "/Volumes/MASSACRE/PROYECTOS_AUTOMATION/serenity-screenplay")
JDK21 = os.environ.get("QUALNEXA_E2E_JDK21", "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home")
JDK17 = os.environ.get("QUALNEXA_E2E_JDK17", "/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home")

failures = []
started = time.time()
projects = {}


def check(name, condition, detail=""):
    print(f"  {'OK ' if condition else 'BAD'} {name}" + ("" if condition else f"  -> {str(detail)[:400]}"), flush=True)
    if not condition:
        failures.append(name)
    return condition


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def new_client():
    """A browser-like client with its own cookie jar (its own session)."""
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()), NoRedirect())


ADMIN = new_client()


def call(method, path, body=None, client=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data=data, method=method,
                                     headers={**({"Content-Type": "application/json"} if data else {}), **(headers or {})})
    try:
        with (client or ADMIN).open(request, timeout=60) as response:
            raw = response.read()
            return response.status, (json.loads(raw) if raw and raw[:1] in b"[{" else raw)
    except urllib.error.HTTPError as error:
        raw = error.read()
        if 300 <= error.code < 400:
            return error.code, error.headers.get("Location")
        try:
            return error.code, json.loads(raw or b"null")
        except ValueError:
            return error.code, raw


def mailbox_token(to, page):
    """Token of the latest dev-mailbox email sent to `to` for `page` (verify, invite, reset)."""
    _, mails = call("GET", "/api/auth/dev-mailbox", client=new_client())
    for mail in mails if isinstance(mails, list) else []:
        if mail["to"] == to and f"/#/auth/{page}?token=" in mail["text"]:
            return urllib.parse.unquote(re.search(r"token=([^\s\"&]+)", mail["text"]).group(1))
    return None


def sign_in():
    """Signs the ADMIN client in; on a new backend creates the first account."""
    email = os.environ.get("QUALNEXA_E2E_ADMIN_EMAIL", "e2e-admin@qualnexa.test")
    password = os.environ.get("QUALNEXA_E2E_ADMIN_PASSWORD")
    _, providers = call("GET", "/api/auth/providers")
    if providers.get("firstAccount"):
        password = password or secrets.token_urlsafe(18)
        status, created = call("POST", "/api/auth/register", {"name": "E2E Admin", "email": email, "password": password})
        check(f"first account created (HTTP {status})", status == 201, created)
        status, verified = call("POST", "/api/auth/verify-email", {"token": mailbox_token(email, "verify")})
        check("first account activated from the dev mailbox and is ADMIN", status == 200 and verified["user"]["role"] == "ADMIN", verified)
    else:
        status, signed = call("POST", "/api/auth/login", {"email": email, "password": password or ""})
        if not check("signed in as the E2E admin", status == 200, signed):
            print("Set QUALNEXA_E2E_ADMIN_EMAIL / QUALNEXA_E2E_ADMIN_PASSWORD for this backend.")
            sys.exit(1)


def plan(project, selection, environment=None):
    body = {"projectId": projects[project]["id"], "selection": selection}
    if environment:
        body["environment"] = environment
    status, value = call("POST", "/api/executions/plan", body)
    assert status == 200, (status, value)
    return value


def wait(job_id, limit=900):
    deadline = time.time() + limit
    while True:
        _, job = call("GET", f"/api/executions/jobs/{job_id}")
        if job["status"] not in ("QUEUED", "RUNNING") or time.time() > deadline:
            return job
        time.sleep(1)


def run(project, selection, environment=None, limit=900):
    value = plan(project, selection, environment)
    if value["status"] != "READY":
        return value, None
    status, job = call("POST", "/api/executions/jobs", {"planId": value["id"]})
    assert status in (200, 201, 202), (status, job)
    return value, wait(job["id"], limit)


def summary(job):
    result = (job or {}).get("result") or {}
    return (job or {}).get("status"), result.get("total"), result.get("passed"), result.get("failed"), result.get("skipped")


def logs_of(job_id):
    entries, after = [], 0
    while True:
        _, page = call("GET", f"/api/executions/jobs/{job_id}/logs?after={after}&limit=5000")
        entries += page["entries"]
        after = page["lastSeq"]
        if not page["hasMore"]:
            return entries


def linked(job):
    tests = ((job or {}).get("result") or {}).get("tests") or []
    return bool(tests) and all(test.get("catalogTestId") for test in tests)


def section(name):
    if ONLY and name not in ONLY:
        return False
    print(f"\n== {name} ({round(time.time() - started)}s)", flush=True)
    return True


def register(name, location):
    status, project = call("POST", "/api/projects/inspect", {"name": name, "sourceType": "LOCAL_PATH", "location": location})
    check(f"{name}: registered (HTTP {status})", status in (200, 201) and project.get("id"), project)
    projects[name] = project
    return project


# --- Session and registration ----------------------------------------------
print("== session", flush=True)
sign_in()
section("register")
karate = register("Karate_v2_demo", KARATE)
serenity = register("serenity-screenplay", SERENITY)
playwright = register("playwright-demo", f"{EXAMPLES}/playwright-demo")
pytest_project = register("pytest-demo", f"{EXAMPLES}/pytest-demo")

if not ONLY or "register" in ONLY:
    check("karate: framework, Java 21, Maven", [f["id"] for f in karate["frameworks"]] == ["karate"]
          and any(r.get("versionConstraint") == "21" for r in karate["runtimes"]) and karate["buildTools"][0]["type"] == "MAVEN",
          (karate["frameworks"], karate["runtimes"], karate["buildTools"]))
    check("karate: catalog 28 scenarios, @ignore declared as skipped", karate["testCatalog"]["testCount"] == 28
          and karate["frameworks"][0].get("skippedLabels") == ["@ignore"], karate["testCatalog"]["testCount"])
    check("karate: environment dev", [e["id"] for e in karate["environments"]] == ["dev"], karate["environments"])
    check("serenity: framework and 2 scenarios", [f["id"] for f in serenity["frameworks"]] == ["serenity"]
          and serenity["testCatalog"]["testCount"] == 2, (serenity["frameworks"], serenity["testCatalog"]["testCount"]))
    check("serenity: environments from serenity.conf", {"ci", "dev", "qa"} <= {e["id"] for e in serenity["environments"]}, serenity["environments"])
    check("playwright: 5 tests, labels @regression/@smoke", playwright["testCatalog"]["testCount"] == 5
          and playwright["testCatalog"]["labels"] == ["@regression", "@smoke"], playwright["testCatalog"])
    check("pytest: 6 tests with markers", pytest_project["testCatalog"]["testCount"] >= 6 and "@smoke" in pytest_project["testCatalog"]["labels"],
          pytest_project["testCatalog"]["labels"])
    again = register("Karate_v2_demo", KARATE)
    check("re-registering the same location keeps the id", again["id"] == karate["id"], (again["id"], karate["id"]))
    _, listed = call("GET", "/api/projects")
    check("projects list has the 4 projects once", sorted(p["name"] for p in listed) == sorted(projects), [p["name"] for p in listed])

# --- Karate -----------------------------------------------------------------
if section("karate"):
    value, job = run("Karate_v2_demo", {"type": "TESTS", "testIds": ["src/test/resources/features/api/create-booking.feature:9"]}, "dev")
    check("scenario -> PASSED 1, karate.env=dev, -Dtest runner", summary(job)[:3] == ("PASSED", 1, 1)
          and "-Dkarate.env=dev" in job["command"] and "create-booking.feature:9" in job["command"], (summary(job), job and job["command"]))
    check("scenario result linked to the catalog", linked(job), job and job.get("result"))

    value, job = run("Karate_v2_demo", {"type": "CONTAINER", "containerId": "src/test/resources/features/api/get-booking.feature"}, "dev")
    check("feature -> PASSED 2", summary(job)[:3] == ("PASSED", 2, 2), summary(job))

    value, job = run("Karate_v2_demo", {"type": "LABELS", "labels": ["@smoke"], "labelMatch": "ANY"}, "dev")
    check("@smoke -> planned matches executed, all passed", job and job["status"] == "PASSED"
          and summary(job)[1] == value["testCount"], (value["testCount"], summary(job), job and job.get("error")))

    value = plan("Karate_v2_demo", {"type": "TESTS", "testIds": ["src/test/resources/features/api/auth-declarative-examples.feature:9"]}, "dev")
    check("@ignore scenario -> plan BLOCKED with explanation", value["status"] == "BLOCKED"
          and any(c["id"] == "skipped-labels" for c in value["readiness"]), value["readiness"])

    value, job = run("Karate_v2_demo", {"type": "ALL"}, "dev", limit=1500)
    skipped_check = next((c for c in value["readiness"] if c["id"] == "skipped-labels"), None)
    check("ALL -> plan warns about @ignore scenarios", skipped_check and skipped_check["status"] == "WARNING", value["readiness"])
    check("ALL -> finishes PASSED or FAILED with results (never ERROR)", job and job["status"] in ("PASSED", "FAILED")
          and (job.get("result") or {}).get("total", 0) > 0, (summary(job), job and job.get("error")))
    print("    ALL:", summary(job), "planned", value["testCount"])
    if job and job["status"] == "FAILED":
        for failure in job["result"]["failures"]:
            print("     failed:", failure["testName"][:60], "|", failure["message"][:120])

# --- Serenity -----------------------------------------------------------------
if section("serenity"):
    value, job = run("serenity-screenplay", {"type": "CONTAINER", "containerId": "src/test/resources/features/loginOpenCart.feature"}, "ci")
    check("login feature (env ci) -> PASSED 1, -Denvironment=ci", summary(job)[:3] == ("PASSED", 1, 1)
          and "-Denvironment=ci" in job["command"], (summary(job), job and job["command"], job and job.get("error")))
    check("feature result linked", linked(job), job and job.get("result"))
    check("Java 11 project runs on the closest JDK (17) with a warning", any(c["id"] == "java-runtime" and c["status"] == "WARNING" for c in value["readiness"]),
          value["readiness"])

    value, job = run("serenity-screenplay", {"type": "TESTS", "testIds": ["src/test/resources/features/loginOpenCart.feature:11"]}, "ci")
    check("scenario -> PASSED 1", summary(job)[:3] == ("PASSED", 1, 1), (summary(job), job and job.get("error")))

    value, job = run("serenity-screenplay", {"type": "LABELS", "labels": ["@Login"], "labelMatch": "ANY"}, "ci")
    check("tag @Login -> PASSED 1 (registrarUsuario not run)", summary(job)[:3] == ("PASSED", 1, 1)
          and "registrarUsuario" not in json.dumps(job.get("result")), (summary(job), job and job.get("error")))

# --- Playwright -----------------------------------------------------------------
if section("playwright"):
    value, job = run("playwright-demo", {"type": "ALL"})
    check("ALL -> FAILED 5/4/1 (one intentional failure)", summary(job) == ("FAILED", 5, 4, 1, 0), summary(job))
    check("ALL results linked, failure categorized", linked(job) and job["result"]["failures"][0]["category"] == "ASSERTION", job and job.get("result"))
    check("HTML report collected as artifact", len(job["artifacts"]) > 0, job["artifacts"])
    status, raw = call("GET", f"/api/executions/jobs/{job['id']}/artifacts/0/download")
    check("artifact download works", status == 200 and len(raw) > 0, status)

    value, job = run("playwright-demo", {"type": "CONTAINER", "containerId": "tests/checkout.spec.ts"})
    check("spec -> PASSED 2", summary(job) == ("PASSED", 2, 2, 0, 0), summary(job))
    value, job = run("playwright-demo", {"type": "LABELS", "labels": ["@smoke"], "labelMatch": "ANY"}, "qa")
    check("@smoke (env qa) -> PASSED 2, planned 2", summary(job) == ("PASSED", 2, 2, 0, 0) and value["testCount"] == 2, (summary(job), value["testCount"]))
    discount = next(t for c in playwright["testCatalog"]["containers"] for t in c["tests"] if "discount" in t["name"])
    value, job = run("playwright-demo", {"type": "TESTS", "testIds": [discount["id"]]})
    check("single test by path:line -> PASSED 1", summary(job) == ("PASSED", 1, 1, 0, 0) and discount["id"] in job["command"], (summary(job), job and job["command"]))

# --- Pytest -----------------------------------------------------------------
if section("pytest"):
    value, job = run("pytest-demo", {"type": "ALL"})
    check("ALL -> FAILED 7/5/1/1", summary(job) == ("FAILED", 7, 5, 1, 1), summary(job))
    check("results linked, message decoded", linked(job) and "&#" not in json.dumps(job["result"]["failures"]), job and job.get("result"))
    value, job = run("pytest-demo", {"type": "LABELS", "labels": ["@smoke"], "labelMatch": "ANY"})
    check("@smoke -> PASSED 3", summary(job) == ("PASSED", 3, 3, 0, 0), summary(job))
    value, job = run("pytest-demo", {"type": "TESTS", "testIds": ["tests/test_cart.py::TestCart::test_remove_item"]})
    check("class method node id -> PASSED 1", summary(job) == ("PASSED", 1, 1, 0, 0), summary(job))
    value, job = run("pytest-demo", {"type": "LABELS", "labels": ["@env"], "labelMatch": "ANY"}, "qa")
    check("env qa reaches the test -> PASSED 1", summary(job) == ("PASSED", 1, 1, 0, 0), summary(job))

# --- Test explorer: source, Examples rows, report names ---------------------------
if section("explorer"):
    import io
    import re
    import zipfile

    kid = projects["Karate_v2_demo"]["id"]
    outline = "src/test/resources/features/api/data-driven.feature:7"
    status, source = call("GET", f"/api/projects/{kid}/tests/source?" + urllib.parse.urlencode({"testId": outline}))
    rows = [row["line"] for row in source["examples"][0]["rows"]] if status == 200 and source.get("examples") else []
    check("Gherkin source with selectable Examples rows", status == 200 and source["language"] == "gherkin" and len(rows) == 2, source)

    value, job = run("Karate_v2_demo", {"type": "TESTS", "testIds": [outline], "exampleLines": {outline: rows}}, "dev")
    check("both Examples rows run once each, linked to the scenario", summary(job)[:3] == ("PASSED", 2, 2)
          and {t["name"][:5] for t in job["result"]["tests"]} == {"[1.1:", "[1.2:"} and all(t.get("catalogTestId") == outline for t in job["result"]["tests"]),
          (summary(job), job and job["command"]))
    check("report bundle named project_ddmmyy_hhmm.zip", job["artifacts"] and re.match(r"^karate-v2-demo_\d{6}_\d{4}\.zip$", job["artifacts"][0]["name"]), job["artifacts"])

    csv_status, csv_source = call("GET", f"/api/projects/{kid}/tests/source?" + urllib.parse.urlencode({"testId": "src/test/resources/features/api/csv-data-driven.feature:7"}))
    check("CSV Examples previewed from the data file", csv_status == 200 and csv_source["examples"][0]["origin"] == "file" and csv_source["examples"][0]["rows"], csv_source.get("examples"))

    pw = projects["playwright-demo"]
    first = pw["testCatalog"]["containers"][0]["tests"][0]
    status, code = call("GET", f"/api/projects/{pw['id']}/tests/source?" + urllib.parse.urlencode({"testId": first["id"]}))
    check("Playwright source is the test() block", status == 200 and code["language"] == "typescript" and code["code"].lstrip().startswith("test("), code)

    value, job = run("serenity-screenplay", {"type": "CONTAINER", "containerId": "src/test/resources/features/loginOpenCart.feature"}, "ci")
    status, raw = call("GET", f"/api/executions/jobs/{job['id']}/artifacts/0/download")
    names = zipfile.ZipFile(io.BytesIO(raw)).namelist() if status == 200 else []
    outcomes = [n for n in names if n.endswith(".json") and len(n.rsplit("/", 1)[-1]) > 60]
    check("Serenity report contains only this execution", len(outcomes) == 1, outcomes)

    status, report = call("GET", "/api/analytics/reports?days=7&tzOffsetMinutes=0")
    check("reports analytics: tests, clusters, slow tests, frameworks", status == 200 and report["kpis"]["testsExecuted"] > 0
          and report["failureClusters"] and report["slowestTests"] and len(report["frameworks"]) == 4, report.get("kpis"))

# --- Configurations -----------------------------------------------------------------
if section("config"):
    sid = projects["serenity-screenplay"]["id"]
    status, saved = call("PUT", f"/api/projects/{sid}/execution-preferences", {"jdkPath": JDK21})
    check("pin JDK 21 for serenity (saved)", status == 200 and saved.get("jdkPath") == JDK21, (status, saved))
    value, job = run("serenity-screenplay", {"type": "CONTAINER", "containerId": "src/test/resources/features/loginOpenCart.feature"}, "ci")
    java = next((c for c in value["readiness"] if c["id"] == "java-runtime"), {})
    check("pinned JDK 21 is used and run PASSED", "21" in java.get("message", "") and summary(job)[:3] == ("PASSED", 1, 1), (java, summary(job)))
    status, cleared = call("PUT", f"/api/projects/{sid}/execution-preferences", {"jdkPath": None})
    check("unpin JDK", status == 200 and not cleared.get("jdkPath"), cleared)

    kid = projects["Karate_v2_demo"]["id"]
    call("PUT", f"/api/projects/{kid}/execution-preferences", {"jdkPath": JDK17})
    value = plan("Karate_v2_demo", {"type": "TESTS", "testIds": ["src/test/resources/features/api/auth.feature:8"]}, "dev")
    java = next((c for c in value["readiness"] if c["id"] == "java-runtime"), {})
    if value["status"] == "READY":
        _, job = call("POST", "/api/executions/jobs", {"planId": value["id"]})
        job = wait(job["id"])
        check("Java 21 project pinned to JDK 17 -> warned and ends ERROR (not FAILED/PASSED)",
              java.get("status") in ("WARNING", "BLOCKED") and job["status"] == "ERROR", (java, summary(job), job.get("error")))
    else:
        check("Java 21 project pinned to JDK 17 -> plan BLOCKED", java.get("status") == "BLOCKED", java)
    call("PUT", f"/api/projects/{kid}/execution-preferences", {"jdkPath": None})

    pid = projects["pytest-demo"]["id"]
    custom = {"executable": ".venv/bin/python", "arguments": ["-m", "pytest", "-m", "smoke", "-p", "no:cacheprovider"], "timeoutMinutes": 5}
    status, saved = call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": custom})
    check("custom command saved", status == 200 and saved.get("customCommand", {}).get("executable") == ".venv/bin/python", (status, saved))
    value, job = run("pytest-demo", {"type": "ALL"})
    check("custom command runs as configured -> PASSED", job and job["status"] == "PASSED" and "-m smoke" in job["command"], (summary(job), job and job["command"], job and job.get("error")))

    call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": {"executable": "qualnexa-missing-binary", "arguments": []}})
    value, job = run("pytest-demo", {"type": "ALL"})
    check("missing executable -> ERROR explained", job and job["status"] == "ERROR" and "not found" in (job.get("error") or ""), (summary(job), job and job.get("error")))

    call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": {"executable": "sh", "arguments": ["-c", "exit 3"]}})
    value, job = run("pytest-demo", {"type": "ALL"})
    check("exit 3 without results -> ERROR", job and job["status"] == "ERROR" and "code 3" in (job.get("error") or ""), (summary(job), job and job.get("error")))

    call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": {"executable": "sleep", "arguments": ["30"], "timeoutMinutes": 0.05}})
    value, job = run("pytest-demo", {"type": "ALL"})
    check("timeout -> TIMEOUT", job and job["status"] == "TIMEOUT", (summary(job), job and job.get("error")))

    call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": {"executable": "python3", "arguments": ["-c", "import os,sys; print('ENV', os.environ.get('QN_FLAG')); sys.exit(0)"], "environment": {"QN_FLAG": "on"}}})
    value, job = run("pytest-demo", {"type": "ALL"})
    output = " ".join(entry["text"] for entry in logs_of(job["id"]))
    check("custom environment variables reach the process", "ENV on" in output, (summary(job), output[-300:]))
    check("exit 0 without test reports -> NO_RESULTS, never PASSED", job["status"] == "NO_RESULTS" and job["lifecycleStatus"] == "COMPLETED", (summary(job), job.get("error")))

    status, cleared = call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": None})
    check("custom command removed", status == 200 and not cleared.get("customCommand"), cleared)
    value, job = run("pytest-demo", {"type": "LABELS", "labels": ["@smoke"], "labelMatch": "ANY"})
    check("back to the framework recipe -> PASSED 3", summary(job) == ("PASSED", 3, 3, 0, 0), summary(job))

    status, body = call("PUT", f"/api/projects/{pid}/execution-preferences", {"customCommand": {"executable": ""}})
    check("invalid preferences rejected with 400", status == 400, (status, body))

# --- Lifecycle: cancel, logs, history, analytics -----------------------------------------
if section("lifecycle"):
    value = plan("serenity-screenplay", {"type": "CONTAINER", "containerId": "src/test/resources/features/loginOpenCart.feature"}, "ci")
    _, job = call("POST", "/api/executions/jobs", {"planId": value["id"]})
    for _ in range(40):
        _, current = call("GET", f"/api/executions/jobs/{job['id']}")
        if current["status"] == "RUNNING":
            break
        time.sleep(0.25)
    time.sleep(2)
    status, body = call("POST", f"/api/executions/jobs/{job['id']}/cancel")
    final = wait(job["id"])
    check("cancel a running execution -> CANCELLED", status in (200, 202) and final["status"] == "CANCELLED", (status, body, summary(final)))
    entries = logs_of(job["id"])
    check("logs kept after cancel, ordered seq", entries and [e["seq"] for e in entries] == list(range(1, len(entries) + 1))
          and any("CANCELLED" in e["text"] for e in entries if e["stream"] == "system"), entries[-3:] if entries else entries)
    status, body = call("POST", f"/api/executions/jobs/{job['id']}/cancel")
    check("cancel a finished execution -> 409/400", status in (400, 409), (status, body))

    _, page = call("GET", "/api/executions?limit=5")
    check("history paginated newest first", len(page["items"]) == 5 and page.get("nextCursor"), page.get("nextCursor"))
    _, nxt = call("GET", f"/api/executions?limit=5&cursor={page['nextCursor']}")
    check("next page has no duplicates", not ({i["id"] for i in page["items"]} & {i["id"] for i in nxt["items"]}))
    _, failed = call("GET", f"/api/executions?status=FAILED&projectId={projects['playwright-demo']['id']}")
    check("history filter by project+status", failed["items"] and all(i["status"] == "FAILED" and i["projectName"] == "playwright-demo" for i in failed["items"]),
          [(i["projectName"], i["status"]) for i in failed["items"]])

    _, everything = call("GET", "/api/executions?limit=200")
    _, dash = call("GET", "/api/analytics/dashboard?days=7&tzOffsetMinutes=0")
    statuses = [i["status"] for i in everything["items"]]
    check("dashboard counts match the stored history", dash["kpis"]["executions"] == len(statuses)
          and dash["kpis"]["passed"] == statuses.count("PASSED") and dash["kpis"]["failed"] == statuses.count("FAILED")
          and dash["kpis"]["cancelled"] == statuses.count("CANCELLED")
          and dash["kpis"]["errors"] == statuses.count("ERROR") + statuses.count("TIMEOUT"),
          (dash["kpis"], {s: statuses.count(s) for s in set(statuses)}))
    check("dashboard: 4 projects in health, failing tests listed", len(dash["projects"]) == 4 and len(dash["failingTests"]) > 0, len(dash["projects"]))
    status, _ = call("GET", "/api/analytics/dashboard?days=3")
    check("dashboard rejects an unsupported period", status == 400, status)

# --- CI ingestion (phase 2): publish script with simulated GitHub / GitLab / Jenkins ----------
if section("ingest"):
    import os
    import shutil
    import subprocess
    import tempfile

    repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    script = os.path.join(repo, "ci", "qualnexa-publish.sh")
    work = tempfile.mkdtemp(prefix="qualnexa-ingest-")

    def publish(token, env, patterns, cwd=work):
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("GITHUB_", "GITLAB_", "CI_", "JENKINS_", "QUALNEXA_", "TF_BUILD"))}
        clean.update({"QUALNEXA_URL": BASE, "QUALNEXA_TOKEN": token, **env})
        done = subprocess.run(["bash", script, *patterns], cwd=cwd, env=clean, capture_output=True, text=True, timeout=180)
        body = done.stderr.rsplit("): ", 1)[-1].strip() if "Published" in done.stderr else done.stderr
        try:
            return done.returncode, json.loads(body)
        except ValueError:
            return done.returncode, done.stderr

    def token_for(project_id, name):
        status, created = call("POST", f"/api/projects/{project_id}/ingest-tokens", {"name": name})
        check(f"token created for {name}", status == 201 and created["token"].startswith("qnx_"), (status, created))
        return created

    status, served = call("GET", "/api/ingest/qualnexa-publish.sh")
    check("publish script served by the backend", status == 200 and b"api/ingest/v1/executions" in served, status)

    # Real Playwright JUnit (the demo has one intentional failure).
    os.makedirs(os.path.join(work, "test-results"))
    subprocess.run(["npx", "playwright", "test", "--reporter=junit"], cwd=f"{EXAMPLES}/playwright-demo",
                   env={**os.environ, "PLAYWRIGHT_JUNIT_OUTPUT_FILE": os.path.join(work, "test-results", "junit.xml")}, capture_output=True, timeout=300)

    pw = projects["playwright-demo"]
    pw_token = token_for(pw["id"], "github-main")
    github = {"GITHUB_ACTIONS": "true", "GITHUB_REF_NAME": "main", "GITHUB_SHA": "a1b2c3d4e5f6a7b8c9d0", "GITHUB_RUN_NUMBER": "77",
              "GITHUB_SERVER_URL": "https://github.com", "GITHUB_REPOSITORY": "acme/web", "GITHUB_RUN_ID": "9001", "GITHUB_RUN_ATTEMPT": "1",
              "GITHUB_JOB": "e2e", "QUALNEXA_ENVIRONMENT": "staging", "QUALNEXA_ANALYZE": "true"}
    code, outcome = publish(pw_token["token"], github, ["test-results/*.xml"])
    check("GitHub: Playwright JUnit published -> FAILED 5/4/1", code == 0 and isinstance(outcome, dict) and outcome.get("status") == "FAILED"
          and outcome["tests"]["total"] == 5 and outcome["tests"]["failed"] == 1, outcome)
    gh_id = outcome.get("executionId") if isinstance(outcome, dict) else None
    _, job = call("GET", f"/api/executions/jobs/{gh_id}")
    check("GitHub origin stored (branch, commit, build, pipeline, environment)", job.get("trigger") == "CI" and job["ci"]["branch"] == "main"
          and job["ci"]["pipelineUrl"] == "https://github.com/acme/web/actions/runs/9001" and job["environment"] == "staging", job.get("ci"))
    check("CI results linked to the catalog", all(t.get("catalogTestId") for t in job["result"]["tests"]), [t.get("catalogTestId") for t in job["result"]["tests"]])
    check("analyze=true started the AI triage (or says why not)", "analysis" in outcome, outcome)

    code, again = publish(pw_token["token"], github, ["test-results/*.xml"])
    check("re-publishing the same run is idempotent", code == 0 and again.get("duplicate") is True and again.get("executionId") == gh_id, again)

    # GitLab: a Karate Surefire report, if one exists on this machine.
    karate_reports = sorted(os.path.join(root, name) for root in [os.path.expanduser("~/.cache/maven-builds/karate-v2-demo/surefire-reports"), os.path.join(KARATE, "target", "surefire-reports")]
                            if os.path.isdir(root) for name in os.listdir(root) if name.startswith("TEST-") and name.endswith(".xml"))
    if karate_reports:
        os.makedirs(os.path.join(work, "karate"))
        shutil.copy(karate_reports[0], os.path.join(work, "karate"))
        kt = token_for(projects["Karate_v2_demo"]["id"], "gitlab")
        gitlab = {"GITLAB_CI": "true", "CI_COMMIT_REF_NAME": "develop", "CI_COMMIT_SHA": "feedbeef1234", "CI_PIPELINE_IID": "12",
                  "CI_JOB_URL": "https://gitlab.com/acme/api/-/jobs/555", "CI_JOB_ID": "555", "QUALNEXA_ENVIRONMENT": "qa"}
        code, outcome = publish(kt["token"], gitlab, ["karate/*.xml"])
        check("GitLab: Karate Surefire published", code == 0 and isinstance(outcome, dict) and outcome.get("status") in ("PASSED", "FAILED") and outcome["tests"]["total"] > 0, outcome)
    else:
        print("    (no Karate surefire report on this machine: GitLab check skipped)")

    # Jenkins: Allure results for a CI-only project.
    status, ci_project = call("POST", "/api/projects/ci", {"name": "Checkout Payments"})
    check("CI-only project registered", status == 201 and ci_project["source"]["type"] == "CI", ci_project)
    value = plan_of = call("POST", "/api/executions/plan", {"projectId": ci_project["id"], "selection": {"type": "ALL"}})[1]
    check("CI-only project cannot be run from Qualnexa", value["status"] == "BLOCKED", value.get("readiness"))
    allure = os.path.join(work, "allure-results")
    os.makedirs(allure)
    for name, data in {
        "a": {"historyId": "pay", "name": "pays with card", "status": "passed", "start": 0, "stop": 1200},
        "b": {"historyId": "total", "name": "computes total", "status": "failed", "statusDetails": {"message": "expected 34 but was 12"}, "start": 0, "stop": 300},
        "c": {"historyId": "refund", "name": "refunds", "status": "passed", "start": 0, "stop": 500},
        "d": {"historyId": "fx", "name": "converts currency", "status": "skipped"},
    }.items():
        with open(os.path.join(allure, f"{name}-result.json"), "w") as handle:
            json.dump(data, handle)
    ct = token_for(ci_project["id"], "jenkins")
    jenkins = {"JENKINS_URL": "https://ci.acme.local/", "GIT_BRANCH": "origin/release/2.0", "GIT_COMMIT": "0badc0de9999", "BUILD_NUMBER": "305",
               "BUILD_URL": "https://ci.acme.local/job/payments/305/", "JOB_NAME": "payments", "QUALNEXA_ENVIRONMENT": "production", "QUALNEXA_FRAMEWORK": "allure"}
    code, outcome = publish(ct["token"], jenkins, ["allure-results/*-result.json"])
    check("Jenkins: Allure results -> FAILED 4 tests (2 passed, 1 failed, 1 skipped)", code == 0 and isinstance(outcome, dict) and outcome.get("status") == "FAILED"
          and [outcome["tests"][key] for key in ("total", "passed", "failed", "skipped")] == [4, 2, 1, 1], outcome)
    _, job = call("GET", f"/api/executions/jobs/{outcome.get('executionId')}")
    check("Jenkins branch without origin/ prefix", job.get("ci", {}).get("branch") == "release/2.0", job.get("ci"))

    # Playwright JSON reporter (real run) and Cucumber JSON (real Serenity / Karate reports).
    os.makedirs(os.path.join(work, "pw-json"))
    subprocess.run(["npx", "playwright", "test", "--reporter=json"], cwd=f"{EXAMPLES}/playwright-demo",
                   env={**os.environ, "PLAYWRIGHT_JSON_OUTPUT_NAME": os.path.join(work, "pw-json", "results.json")}, capture_output=True, timeout=300)
    with open(os.path.join(work, "pw-json", "package.json"), "w") as handle:
        handle.write('{"name": "not-a-report"}')
    pj_token = token_for(pw["id"], "github-json")
    code, outcome = publish(pj_token["token"], {**github, "GITHUB_RUN_ID": "9002", "QUALNEXA_ANALYZE": ""}, ["pw-json/*.json"])
    check("Playwright JSON reporter published -> FAILED 5/4/1", code == 0 and isinstance(outcome, dict) and outcome.get("status") == "FAILED"
          and outcome["tests"]["total"] == 5 and outcome["tests"]["failed"] == 1, outcome)
    _, job = call("GET", f"/api/executions/jobs/{outcome.get('executionId')}")
    check("Playwright JSON results linked to the catalog by spec", all(t.get("catalogTestId") for t in job["result"]["tests"]), [(t["name"], t.get("catalogTestId")) for t in job["result"]["tests"]])
    _, log = call("GET", f"/api/executions/jobs/{outcome.get('executionId')}/logs")
    log_text = json.dumps(log)
    check("unrecognised JSON (package.json) ignored and noted in the log", "Ignored package.json" in log_text, log_text[:300])

    cucumber_sources = [os.path.join(SERENITY, "target", "cucumber.json")]
    karate_cucumber = sorted(os.path.join(root, name) for root in [os.path.join(KARATE, "target", d, "cucumber-json") for d in (os.listdir(os.path.join(KARATE, "target")) if os.path.isdir(os.path.join(KARATE, "target")) else []) if d.startswith("karate-reports")]
                             if os.path.isdir(root) for name in os.listdir(root) if name.endswith(".json") and not name.startswith("._"))
    cucumber_sources += karate_cucumber[:4]
    def readable_cucumber(path):
        try:
            with open(path) as handle:
                return isinstance(json.load(handle), list)
        except (OSError, ValueError):
            return False

    cucumber_sources = [path for path in cucumber_sources if os.path.isfile(path) and readable_cucumber(path)]
    if cucumber_sources:
        os.makedirs(os.path.join(work, "cucumber"))
        for index, path in enumerate(cucumber_sources):
            shutil.copy(path, os.path.join(work, "cucumber", f"cucumber-{index}.json"))
        expected = 0
        for path in cucumber_sources:
            with open(path) as handle:
                expected += sum(1 for feature in json.load(handle) for element in feature.get("elements", []) if element.get("type") != "background")
        sc_token = token_for(projects["serenity-screenplay"]["id"], "jenkins-cucumber")
        code, outcome = publish(sc_token["token"], {**jenkins, "BUILD_NUMBER": "306", "QUALNEXA_FRAMEWORK": "cucumber", "QUALNEXA_ENVIRONMENT": "uat"}, ["cucumber/*.json"])
        check(f"Cucumber JSON (Serenity + Karate, {len(cucumber_sources)} files) -> {expected} scenarios", code == 0 and isinstance(outcome, dict)
              and outcome.get("status") in ("PASSED", "FAILED") and outcome["tests"]["total"] == expected, outcome)
        _, job = call("GET", f"/api/executions/jobs/{outcome.get('executionId')}")
        check("Cucumber JSON tests keep their steps", all(t.get("steps") for t in job["result"]["tests"]), [t["name"] for t in job["result"]["tests"] if not t.get("steps")])
    else:
        print("    (no Cucumber JSON report on this machine: Cucumber JSON check skipped)")

    # History filters and facets.
    _, by_branch = call("GET", "/api/executions?branch=main&limit=50")
    check("history filter by branch", by_branch["items"] and all(item.get("ci", {}).get("branch") == "main" for item in by_branch["items"]), [i.get("ci") for i in by_branch["items"]])
    _, by_env = call("GET", "/api/executions?environment=production&trigger=CI")
    check("history filter by environment + trigger", len(by_env["items"]) == 1, by_env["items"])
    _, facets = call("GET", "/api/executions/facets")
    check("facets list CI branches", {"main", "release/2.0"} <= set(facets["branches"]), facets)

    # Failure paths of the script.
    os.makedirs(os.path.join(work, "empty"))
    code, _ = publish(ct["token"], jenkins, ["nothing/*.xml"], cwd=os.path.join(work, "empty"))
    check("no result files: warning, exit 0", code == 0)
    code, _ = publish(ct["token"], {**jenkins, "QUALNEXA_STRICT": "true"}, ["nothing/*.xml"], cwd=os.path.join(work, "empty"))
    check("no result files with QUALNEXA_STRICT: exit 1", code == 1)
    call("DELETE", f"/api/ingest-tokens/{ct['info']['id']}")
    code, message = publish(ct["token"], jenkins, ["allure-results/*-result.json"])
    check("revoked token: publication fails (exit 1, HTTP 401)", code == 1 and "401" in str(message), message)

    _, dash = call("GET", "/api/analytics/dashboard?days=7&tzOffsetMinutes=0")
    check("dashboard includes the CI-only project", any(p["projectName"] == "Checkout Payments" and p["executions"] == 1 for p in dash["projects"]), [p["projectName"] for p in dash["projects"]])
    shutil.rmtree(work, ignore_errors=True)

# --- Environment / branch comparison and test history ------------------------
if section("compare"):
    import subprocess
    import tempfile

    status, demo = call("POST", "/api/projects/ci", {"name": f"Compare Demo {secrets.token_hex(2)}"})
    check("compare: CI-only project registered", status == 201, demo)
    status, created = call("POST", f"/api/projects/{demo['id']}/ingest-tokens", {"name": "compare"})
    token = created["token"]
    work = tempfile.mkdtemp(prefix="qualnexa-compare-")

    def junit(cases):
        rows = []
        for name, outcome, seconds in cases:
            body = f'<failure message="expected 200 but was 500 ({name})">AssertionError</failure>' if outcome == "F" else ""
            rows.append(f'<testcase classname="checkout.spec.ts" name="{name}" time="{seconds}">{body}</testcase>')
        failures = sum(1 for _, outcome, _ in cases if outcome == "F")
        return f'<testsuites><testsuite name="checkout.spec.ts" tests="{len(cases)}" failures="{failures}">{"".join(rows)}</testsuite></testsuites>'

    def publish_junit(index, branch, environment, cases):
        path = os.path.join(work, f"TEST-{index}.xml")
        with open(path, "w") as handle:
            handle.write(junit(cases))
        done = subprocess.run(["curl", "-s", "-H", f"Authorization: Bearer {token}", "--form-string", "ciProvider=github", "--form-string", f"branch={branch}",
                               "--form-string", f"environment={environment}", "--form-string", f"pipelineUrl=https://github.com/acme/checkout/actions/runs/{index}",
                               "-F", f"file=@{path}", f"{BASE}/api/ingest/v1/executions"], capture_output=True, text=True, timeout=60)
        outcome = json.loads(done.stdout)
        time.sleep(0.05)
        return outcome

    # Oldest -> newest.
    first = publish_junit(1, "main", "qa", [("pays", "P", 0.1), ("refunds", "P", 0.1), ("lists orders", "P", 0.1)])
    publish_junit(2, "main", "staging", [("pays", "F", 0.1), ("refunds", "P", 0.1), ("lists orders", "P", 3.0)])
    publish_junit(3, "feature/pay", "qa", [("pays", "P", 0.1), ("refunds", "F", 0.1), ("new checkout", "P", 0.2)])
    check("compare: 3 CI runs published", first.get("status") == "PASSED", first)

    q = f"/api/analytics/comparison?projectId={demo['id']}&days=7&tzOffsetMinutes=0"
    _, env_overview = call("GET", q + "&dimension=environment")
    values = {item["value"]: item for item in env_overview["values"]}
    check("environments: qa 2 runs 50%, staging 1 run 0%", values.get("qa", {}).get("executions") == 2 and values["qa"]["passRate"] == 0.5
          and values.get("staging", {}).get("passRate") == 0, values)

    _, env = call("GET", q + "&dimension=environment&a=qa&b=staging")
    verdicts = {test["name"]: test["verdict"] for test in env["comparison"]["tests"]}
    check("qa -> staging: pays REGRESSION, refunds IMPROVED, lists orders SLOWER, new checkout ONLY_A",
          verdicts == {"pays": "REGRESSION", "refunds": "IMPROVED", "lists orders": "SLOWER", "new checkout": "ONLY_A"}, verdicts)
    regression = next(test for test in env["comparison"]["tests"] if test["verdict"] == "REGRESSION")
    check("regression shows the failure message of B", "expected 200 but was 500" in (regression["b"].get("lastFailureMessage") or ""), regression)
    check("tests listed by severity", [test["verdict"] for test in env["comparison"]["tests"]] == ["REGRESSION", "SLOWER", "IMPROVED", "ONLY_A"], [t["verdict"] for t in env["comparison"]["tests"]])

    _, br = call("GET", q + "&dimension=branch&a=main&b=" + urllib.parse.quote("feature/pay"))
    verdicts = {test["name"]: test["verdict"] for test in br["comparison"]["tests"]}
    check("main -> feature/pay: refunds REGRESSION, pays IMPROVED, lists orders ONLY_A, new checkout ONLY_B",
          verdicts == {"refunds": "REGRESSION", "pays": "IMPROVED", "lists orders": "ONLY_A", "new checkout": "ONLY_B"}, verdicts)
    check("comparing a value with itself -> 400", call("GET", q + "&dimension=branch&a=main&b=main")[0] == 400)

    _, history = call("GET", f"/api/analytics/test-history?projectId={demo['id']}&testKey={urllib.parse.quote(regression['testKey'])}&days=30")
    stats = history.get("stats", {})
    by_env = {item["value"]: (item["runs"], item["passRate"]) for item in history.get("byEnvironment", [])}
    check("test history of 'pays': 3 runs, streak 1 pass, flip rate 100%", stats.get("runs") == 3 and stats.get("streak") == {"outcome": "PASS", "count": 1} and stats.get("flipRate") == 1, stats)
    check("test history breakdown by environment (qa 2/100%, staging 1/0%)", by_env == {"qa": (2, 1), "staging": (1, 0)}, by_env)
    check("test history entries carry origin, branch and environment", all(e["trigger"] == "CI" and e.get("branch") and e.get("environment") for e in history["entries"]), history["entries"][:1])

    # One catalog test, local and CI runs together (needs the playwright and ingest sections).
    pw = projects.get("playwright-demo")
    if pw and (not ONLY or {"playwright", "ingest"} <= ONLY):
        _, jobs = call("GET", f"/api/executions?projectId={pw['id']}&trigger=CI&limit=5")
        ci_job = next(iter(jobs.get("items", [])), None)
        _, full = call("GET", f"/api/executions/jobs/{ci_job['id']}") if ci_job else (0, {})
        linked_test = next((t for t in full.get("result", {}).get("tests", []) if t.get("catalogTestId")), None)
        check("a CI run of playwright-demo has catalog-linked tests", linked_test is not None, ci_job)
        if linked_test:
            _, h = call("GET", f"/api/analytics/test-history?projectId={pw['id']}&testKey={urllib.parse.quote('c:' + linked_test['catalogTestId'])}&days=30")
            triggers = {entry["trigger"] for entry in h.get("entries", [])}
            check("catalog test history joins local and CI runs", {"MANUAL", "CI"} <= triggers, triggers)

    status, job = call("GET", f"/api/executions/jobs/{first['executionId']}")
    check("an execution can be fetched by id for direct links", status == 200 and job.get("id") == first["executionId"], status)
    check("unknown execution id -> 404", call("GET", "/api/executions/jobs/does-not-exist")[0] == 404)

# --- Accounts, roles, settings ----------------------------------------------
if section("accounts"):
    anonymous = new_client()
    status, body = call("GET", "/api/projects", client=anonymous)
    check("no session: the API answers 401 and no data", status == 401 and "id" not in json.dumps(body), (status, body))
    status, _ = call("GET", "/api/settings/config", client=anonymous)
    check("no session: settings are not readable", status == 401, status)
    _, me = call("GET", "/api/auth/me")
    check("the E2E admin is ADMIN", me["user"]["role"] == "ADMIN", me)

    run_id = secrets.token_hex(3)
    stranger = f"stranger-{run_id}@nowhere.test"
    status, body = call("POST", "/api/auth/register", {"name": "Stranger", "email": stranger, "password": secrets.token_urlsafe(14)}, client=anonymous)
    check("sign-up without invitation or allowed domain -> 403", status == 403 and body.get("code") == "not_invited", (status, body))

    # Invitation -> member.
    member_email = f"member-{run_id}@e2e.test"
    status, invited = call("POST", "/api/team/invitations", {"email": member_email, "role": "MEMBER"})
    check("admin invites a member", status == 201, (status, invited))
    token = mailbox_token(member_email, "invite")
    member = new_client()
    status, view = call("GET", f"/api/auth/invitations/{urllib.parse.quote(token or 'x')}", client=member)
    check("invitation shows email and inviter", status == 200 and view.get("email") == member_email and view.get("invitedBy") == "E2E Admin", view)
    member_password = secrets.token_urlsafe(14)
    status, joined = call("POST", f"/api/auth/invitations/{urllib.parse.quote(token or 'x')}/accept", {"name": "Bo Member", "password": member_password}, client=member)
    check("invitation accepted: verified MEMBER with a session", status == 200 and joined["user"]["role"] == "MEMBER" and joined["user"]["verified"], joined)
    status, again = call("POST", f"/api/auth/invitations/{urllib.parse.quote(token or 'x')}/accept", {"name": "X", "password": member_password}, client=new_client())
    check("an invitation works only once", status == 404, (status, again))
    check("member reads projects", call("GET", "/api/projects", client=member)[0] == 200)
    check("member cannot manage the team (403)", call("GET", "/api/team", client=member)[0] == 403)
    check("member cannot read settings (403)", call("GET", "/api/settings/config", client=member)[0] == 403)
    some_project = next(iter(projects.values()), None)
    if some_project:
        check("member cannot create CI tokens (403)", call("POST", f"/api/projects/{some_project['id']}/ingest-tokens", {"name": "x"}, client=member)[0] == 403)

    # Allowed domain -> sign-up with activation email.
    status, saved = call("PUT", "/api/settings/config", {"changes": {"QUALNEXA_ALLOWED_DOMAINS": "e2e-allowed.test"}})
    check("admin sets an allowed domain", status == 200, saved)
    luis = f"luis-{run_id}@e2e-allowed.test"
    luis_client = new_client()
    luis_password = secrets.token_urlsafe(14)
    status, body = call("POST", "/api/auth/register", {"name": "Luis", "email": luis, "password": luis_password}, client=luis_client)
    check("allowed domain can sign up (activation by email)", status == 201 and body.get("verificationRequired"), (status, body))
    check("not activated: login refused (403 unverified)", call("POST", "/api/auth/login", {"email": luis, "password": luis_password}, client=luis_client)[1].get("code") == "unverified")
    status, activated = call("POST", "/api/auth/verify-email", {"token": mailbox_token(luis, "verify")}, client=luis_client)
    check("activated as MEMBER", status == 200 and activated["user"]["role"] == "MEMBER", activated)
    call("PUT", "/api/settings/config", {"changes": {"QUALNEXA_ALLOWED_DOMAINS": None}})

    # Password reset closes the other sessions.
    reset_client = new_client()
    call("POST", "/api/auth/password-reset", {"email": luis}, client=reset_client)
    new_password = secrets.token_urlsafe(14)
    status, _ = call("POST", "/api/auth/password-reset/confirm", {"token": mailbox_token(luis, "reset"), "password": new_password}, client=reset_client)
    check("password reset via email link", status == 200)
    check("old session closed after the reset", call("GET", "/api/projects", client=luis_client)[0] == 401)
    check("login with the new password", call("POST", "/api/auth/login", {"email": luis, "password": new_password}, client=new_client())[0] == 200)

    # CSRF and OAuth state.
    status, _ = call("PATCH", "/api/auth/me", {"name": "Pwned"}, client=member, headers={"Origin": "https://evil.example"})
    check("state change from a foreign origin -> 403", status == 403, status)
    status, location = call("GET", "/api/auth/oauth/google/callback?code=forged&state=forged", client=new_client())
    check("OAuth callback with a forged state is refused", status == 302 and "error=oauth_state" in str(location), (status, location))

    # Roles: last admin, disable.
    _, team = call("GET", "/api/team")
    me_id = me["user"]["id"]
    admins = [user for user in team["users"] if user["role"] == "ADMIN" and user["status"] == "ACTIVE"]
    if len(admins) == 1:
        check("the last admin cannot be demoted (409)", call("PATCH", f"/api/team/users/{me_id}", {"role": "MEMBER"})[0] == 409)
    bo = next(user for user in team["users"] if user["email"] == member_email)
    check("disable a member", call("PATCH", f"/api/team/users/{bo['id']}", {"status": "DISABLED"})[0] == 200)
    check("a disabled member is signed out (401)", call("GET", "/api/projects", client=member)[0] == 401)
    check("a disabled member cannot sign in", call("POST", "/api/auth/login", {"email": member_email, "password": member_password}, client=new_client())[1].get("code") == "disabled")

    # Settings: secrets are write-only; email and AI tests are real.
    fake = "sk-e2e-" + secrets.token_hex(12)
    status, config = call("PUT", "/api/settings/config", {"changes": {"OPENAI_API_KEY": fake}})
    check("a secret is saved but never returned", status == 200 and fake not in json.dumps(config)
          and next(item for item in config["settings"] if item["key"] == "OPENAI_API_KEY")["hint"] == "…" + fake[-4:], status)
    call("PUT", "/api/settings/config", {"changes": {"OPENAI_API_KEY": None}})
    status, mail = call("POST", "/api/settings/test/email")
    check("test email delivered (dev mailbox)", status == 200 and mail.get("delivery") in ("dev", "resend"), mail)
    status, bad = call("PUT", "/api/settings/config", {"changes": {"QUALNEXA_SESSION_DAYS": 0}})
    check("invalid setting -> 400", status == 400, bad)
    if os.environ.get("QUALNEXA_E2E_OLLAMA_MODEL"):
        status, config = call("PUT", "/api/settings/config", {"changes": {"QUALNEXA_AI_PROVIDER": "ollama", "QUALNEXA_AI_MODEL": os.environ["QUALNEXA_E2E_OLLAMA_MODEL"]}})
        locked = any(item["key"] == "QUALNEXA_AI_PROVIDER" and item["locked"] for item in config.get("settings", []))
        if locked:
            print("    (AI provider set by the environment: configured from Settings skipped)")
        status, tested = call("POST", "/api/settings/test/ai")
        check("AI connection test answers", status == 200 and tested.get("ok"), tested)


# --- Notifications (Slack / Teams / email) ----------------------------------
if section("notifications"):
    import http.server
    import ssl
    import subprocess
    import tempfile
    import threading

    cert, key = os.environ.get("QUALNEXA_E2E_TLS_CERT"), os.environ.get("QUALNEXA_E2E_TLS_KEY")
    if not (cert and key):
        print("    (QUALNEXA_E2E_TLS_CERT/KEY not set: notifications section skipped)")
    else:
        received = []
        fail_once = {"/flaky": 1}

        class Receiver(http.server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
                if self.path == "/gone":
                    self.send_response(404); self.end_headers(); self.wfile.write(b"webhook not found"); return
                if fail_once.get(self.path, 0) > 0:
                    fail_once[self.path] -= 1
                    self.send_response(500); self.end_headers(); self.wfile.write(b"try later"); return
                received.append((self.path, json.loads(body or b"null")))
                self.send_response(200); self.end_headers(); self.wfile.write(b"ok")

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Receiver)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        hook = f"https://127.0.0.1:{server.server_address[1]}"
        threading.Thread(target=server.serve_forever, daemon=True).start()

        def texts(path):
            return [json.dumps(body) for p, body in received if p == path]

        def wait_for(condition, limit=60):
            deadline = time.time() + limit
            while time.time() < deadline:
                value = condition()
                if value:
                    return value
                time.sleep(0.5)
            return condition()

        status, _ = call("POST", "/api/notifications/channels", {"type": "SLACK", "name": "bad", "url": "http://10.0.0.5/hook"})
        check("webhook over plain http is refused (400)", status == 400, status)

        channels = {}
        for name, type_, extra in [("slack", "SLACK", {"url": f"{hook}/slack"}), ("teams", "TEAMS", {"url": f"{hook}/teams"}),
                                   ("gone", "SLACK", {"url": f"{hook}/gone"}), ("flaky", "SLACK", {"url": f"{hook}/flaky"}),
                                   ("email", "EMAIL", {"recipients": ["qa-lead@e2e.test"]})]:
            status, created = call("POST", "/api/notifications/channels", {"type": type_, "name": f"e2e-{name}", **extra})
            channels[name] = created
            check(f"channel {name} created", status == 201, created)
        _, listed = call("GET", "/api/notifications/channels")
        check("webhook URLs never returned", hook not in json.dumps(listed), [c.get("hint") for c in listed])

        status, tested = call("POST", f"/api/notifications/channels/{channels['teams']['id']}/test")
        check("test message delivered to Teams as an Adaptive Card", status == 200 and wait_for(lambda: any("AdaptiveCard" in t and "test notification" in t for t in texts("/teams")), 10), tested)

        status, demo = call("POST", "/api/projects/ci", {"name": f"Notify Demo {secrets.token_hex(2)}"})
        _, created = call("POST", f"/api/projects/{demo['id']}/ingest-tokens", {"name": "notify"})
        token = created["token"]
        all_ids = [c["id"] for c in channels.values()]
        status, rule = call("POST", "/api/notifications/rules", {"name": "Checkout alerts", "events": ["EXECUTION_FAILED", "REGRESSION", "NEW_FLAKY", "RECOVERED"],
                                                                 "filters": {"projectIds": [demo["id"]], "branches": ["main"]}, "channelIds": all_ids})
        check("rule created", status == 201, rule)
        status, drop = call("POST", "/api/notifications/rules", {"name": "Pass rate", "events": ["PASS_RATE_DROP"], "passRateThreshold": 0.8,
                                                                 "filters": {"projectIds": [demo["id"]]}, "channelIds": [channels["slack"]["id"]]})
        check("pass-rate rule created", status == 201, drop)
        call("POST", "/api/notifications/rules", {"name": "Other branch", "events": ["EXECUTION_FAILED"], "filters": {"projectIds": [demo["id"]], "branches": ["release/*"]}, "channelIds": [channels["slack"]["id"]]})
        if os.environ.get("QUALNEXA_E2E_OLLAMA_MODEL"):
            call("POST", "/api/notifications/rules", {"name": "AI", "events": ["EXECUTION_FAILED"], "filters": {"projectIds": [demo["id"]]}, "channelIds": [channels["email"]["id"]], "includeAi": True})

        work = tempfile.mkdtemp(prefix="qualnexa-notify-")

        def publish(index, cases):
            path = os.path.join(work, f"TEST-{index}.xml")
            rows = "".join(f'<testcase classname="checkout.spec.ts" name="{n}" time="0.1">' + (f'<failure message="expected 200 but was 500 ({n})">AssertionError</failure>' if o == "F" else "") + "</testcase>" for n, o in cases)
            with open(path, "w") as handle:
                handle.write(f'<testsuites><testsuite name="checkout" tests="{len(cases)}">{rows}</testsuite></testsuites>')
            done = subprocess.run(["curl", "-s", "-H", f"Authorization: Bearer {token}", "--form-string", "ciProvider=github", "--form-string", "branch=main",
                                   "--form-string", "environment=qa", "--form-string", "commit=feedc0ffee12", "--form-string", f"pipelineUrl=https://github.com/acme/checkout/actions/runs/{index}",
                                   "-F", f"file=@{path}", f"{BASE}/api/ingest/v1/executions"], capture_output=True, text=True, timeout=60)
            time.sleep(1.0)
            return json.loads(done.stdout)

        for index in (1, 2, 3):
            publish(index, [("pays", "P"), ("refunds", "P")])
        check("passing runs send nothing", not texts("/slack"), texts("/slack"))

        failing = publish(4, [("pays", "F"), ("refunds", "P")])
        slack = wait_for(lambda: len(texts("/slack")) >= 4 and texts("/slack"))
        joined = " ".join(slack or [])
        check("Slack: execution failed + regression + new unstable test + pass-rate drop",
              all(title in joined for title in ["Execution failed", "Regression detected", "New unstable test", "Pass rate dropped"]), [json.loads(t)["text"][:60] for t in slack or []])
        check("Slack message carries branch, commit, failure and report link", "main" in joined and "feedc0f" in joined and "expected 200 but was 500 (pays)" in joined and f"#/reports/{failing['executionId']}" in joined)
        check("release/* rule did not fire for main", "Other branch" not in json.dumps(call("GET", "/api/notifications/deliveries?limit=100")[1]))
        check("Teams received the alerts as Adaptive Cards", wait_for(lambda: sum("AdaptiveCard" in t and "Regression detected" in t for t in texts("/teams")) >= 1, 10))

        _, deliveries = call("GET", "/api/notifications/deliveries?limit=100")
        gone = [d for d in deliveries if d["channelName"] == "e2e-gone"]
        flaky = [d for d in deliveries if d["channelName"] == "e2e-flaky" and d["kind"] == "ALERT"]
        check("a 404 webhook is recorded as failed with the provider answer", gone and all(d["status"] == "FAILED" and "404" in (d.get("error") or "") for d in gone), gone[:1])
        check("a 500 is retried and then delivered", any(d["status"] == "SENT" and d["attempts"] == 2 for d in flaky), [(d["status"], d["attempts"]) for d in flaky])
        check("no webhook URL in delivery errors", hook not in json.dumps(deliveries))
        mails = wait_for(lambda: [m for m in call("GET", "/api/auth/dev-mailbox", client=new_client())[1] if m["to"] == "qa-lead@e2e.test"], 10)
        check("email channel received the alert", any("Execution failed" in m["subject"] for m in mails or []), [m["subject"] for m in mails or []])

        before = len(texts("/slack"))
        publish(5, [("pays", "F"), ("refunds", "P")])
        time.sleep(3)
        _, deliveries = call("GET", "/api/notifications/deliveries?status=SUPPRESSED&limit=100")
        check("the same failure again is suppressed (no new Slack message)", len(texts("/slack")) == before and len(deliveries) >= 1, (len(texts("/slack")), before, len(deliveries)))

        publish(6, [("pays", "P"), ("refunds", "P")])
        check("back to green is announced", wait_for(lambda: any("Back to green" in t for t in texts("/slack")), 15))

        if os.environ.get("QUALNEXA_E2E_OLLAMA_MODEL"):
            ai = wait_for(lambda: [d for d in call("GET", "/api/notifications/deliveries?limit=200")[1] if d["kind"] == "AI_FOLLOW_UP" and d["status"] in ("SENT", "SKIPPED")], 420)
            check("AI follow-up delivered after the triage (local model)", any(d["status"] == "SENT" for d in ai or []), ai)

        server.shutdown()

# --- Read-only endpoints the UI uses -----------------------------------------
if section("read"):
    for path in ["/api/projects", "/api/executions/jobs", "/api/environment/doctor", "/api/settings/summary"]:
        status, _ = call("GET", path)
        check(f"GET {path} -> 200", status == 200, status)

print(f"\n{'ALL OK' if not failures else 'FAILURES (' + str(len(failures)) + '): ' + ' | '.join(failures)}  [{round(time.time() - started)}s]")
sys.exit(1 if failures else 0)
