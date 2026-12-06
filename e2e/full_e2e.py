"""Full end-to-end test of Qualnexa against a running backend (real projects, real processes).

Usage:
  python3 -I e2e/full_e2e.py <base_url> [section,...]
Sections: register, karate, serenity, playwright, pytest, explorer, config, lifecycle, read

Projects (override with environment variables):
  QUALNEXA_E2E_KARATE    Karate_v2_demo checkout
  QUALNEXA_E2E_SERENITY  serenity-screenplay checkout
  QUALNEXA_E2E_JDK21 / QUALNEXA_E2E_JDK17  JDK homes for the configuration checks
The Playwright and Pytest demos come from this repository's examples/.
Use a throwaway backend (PORT and QUALNEXA_DATA_DIR): the run registers projects,
changes their execution preferences and leaves executions behind.
"""
import json
import os
import sys
import time
import urllib.error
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


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data=data, method=method,
                                     headers={"Content-Type": "application/json"} if data else {})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            raw = response.read()
            return response.status, (json.loads(raw) if raw and raw[:1] in b"[{" else raw)
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            return error.code, json.loads(raw or b"null")
        except ValueError:
            return error.code, raw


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


# --- Registration and catalogs --------------------------------------------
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
    import urllib.parse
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
    check("custom environment variables reach the process", job["status"] == "PASSED" and "ENV on" in output, (summary(job), output[-300:]))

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

# --- Read-only endpoints the UI uses -----------------------------------------
if section("read"):
    for path in ["/api/projects", "/api/executions/jobs", "/api/environment/doctor", "/api/settings/summary"]:
        status, _ = call("GET", path)
        check(f"GET {path} -> 200", status == 200, status)

print(f"\n{'ALL OK' if not failures else 'FAILURES (' + str(len(failures)) + '): ' + ' | '.join(failures)}  [{round(time.time() - started)}s]")
sys.exit(1 if failures else 0)
