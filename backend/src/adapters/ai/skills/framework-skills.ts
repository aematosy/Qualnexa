import type { AnalystSkill } from "../../../core/ai/skills/skill.js";

/** What the analyst knows about each testing tool. A new tool is one more entry. */
export const FRAMEWORK_SKILLS: AnalystSkill[] = [
  {
    id: "cypress", title: "Cypress", kind: "TOOL", matches: /cypress/i,
    description: "Failures of Cypress tests.",
    instructions: `- "Timed out retrying after Nms: Expected to find element": the element never appeared. Before blaming the selector check that the visit and the login worked: a blank or login page gives the same message.
- "cy.visit() failed trying to load" or a non-2xx status: baseUrl, the environment or the application being down.
- "the element is detached from the DOM": the page redrew between commands. Query again after the action instead of keeping the element.
- "is being covered by another element" or "not visible": a modal, banner or animation. Prefer closing it over { force: true }.
- "The following error originated from your application code": an uncaught exception of the application. It can be a product bug even when the test did not look for it.
- cy.intercept with cy.wait('@alias') that times out: the request did not happen, or the route does not match.
- Cypress.env() undefined: variables come from cypress.env.json, CYPRESS_* or the config; a .env file is only read if the project loads it.
- Each test starts with a clean session (testIsolation). A test that needs the login of the previous one fails alone: use cy.session or beforeEach.
- A "before each" hook that fails skips the rest of its block: the cause is the hook, not those tests.`,
  },
  {
    id: "playwright", title: "Playwright", kind: "TOOL", matches: /playwright/i,
    description: "Failures of Playwright tests, in Node, Python or Java.",
    instructions: `- "strict mode violation: locator resolved to N elements": the locator is ambiguous. Use a role with name, a test id or a narrower scope.
- "Timeout exceeded while waiting for": read the call log below it. It says whether the element was not found, not visible, not enabled or covered.
- "Test timeout of N ms exceeded" is the whole test; an expect timeout is one check. They have different causes.
- "Executable doesn't exist" or "Host system is missing dependencies": the browsers are not installed. It is INFRASTRUCTURE.
- "Target page, context or browser has been closed": an await is missing, the test ended first or the browser crashed.
- net::ERR_CONNECTION_REFUSED or ERR_NAME_NOT_RESOLVED in page.goto: baseURL or the environment.
- Failures after a redirect to login: the saved storageState expired or belongs to another environment.
- toHaveScreenshot differences: a baseline of another system or browser is not a product bug.
- Failing in only one browser project is evidence: say which one.
- Passing on retry means unstable, not solved.`,
  },
  {
    id: "selenium", title: "Selenium", kind: "TOOL", matches: /selenium|selenide|webdriver|serenity/i,
    description: "Failures of tests that move a browser with WebDriver.",
    instructions: `- NoSuchElementException: the locator, the wrong page, an iframe not entered or a missing wait. Look at which page it was on.
- StaleElementReferenceException: the page redrew. Find the element again just before using it.
- ElementClickInterceptedException: something covers it (cookie banner, loader). Wait until it goes or close it.
- TimeoutException of WebDriverWait: read the condition that was expected; it says what did not happen.
- SessionNotCreatedException, "only supports Chrome version": browser and driver do not match. It is INFRASTRUCTURE.
- "unable to obtain driver" or a refused connection to the hub: Selenium Manager without network, or the remote grid. With BrowserStack or similar, 401 is the account and a queue timeout is the plan.
- UnhandledAlertException: an unexpected alert of the application; its text is evidence.
- Mixing implicit and explicit waits makes unpredictable times.
- A failure in the setup method makes every test of the class fail: report one cause.`,
  },
  {
    id: "serenity", title: "Serenity and Cucumber", kind: "TOOL", matches: /serenity|cucumber/i,
    description: "Failures of Serenity BDD, Screenplay and Cucumber scenarios.",
    instructions: `- Find the first step that is not passed. The steps after it are skipped and are not failures of their own.
- Serenity separates FAILURE (an assertion did not match), ERROR (an exception) and COMPROMISED (the test could not be trusted, usually the environment).
- "Undefined step" or "UndefinedStepException": the text of the step has no definition, or the glue package is wrong. It is a TEST_BUG.
- "AmbiguousStepDefinitionsException": two definitions match the same text.
- In Screenplay the failed task or question of the actor says the intention; the exception below says the technical cause. Use both.
- Settings come from serenity.conf or serenity.properties, by environment: check that the environment used in the run exists there.
- A failed Before hook compromises the whole scenario.
- In a Scenario Outline, say which row of Examples fails: if only some do, suspect the data.`,
  },
  {
    id: "karate", title: "Karate", kind: "TOOL", matches: /karate/i,
    description: "Failures of Karate API scenarios.",
    instructions: `- "status code was: X, expected: Y": read the body of the response in the log before deciding. 401 or 403 is access, 404 the route or the data, 400 or 422 the request, 5xx the service.
- "match failed": the lines below give the path ($.field), the actual value and the expected one. Say those three.
- A changed or new field in the response can be a deliberate contract change: ask to confirm it before calling it a product bug.
- "javascript evaluation failed" or "not defined": a variable that karate-config.js does not define for that karate.env, or a wrong read().
- A Background that fails, or a "call read" to a login feature, makes every scenario fail: one cause.
- callonce and callSingle share the result: an expired token there fails many scenarios.
- "java.net.ConnectException" or "UnknownHostException": baseUrl of that environment or the service being down.
- In parallel, scenarios that share data in the server can step on each other.`,
  },
  {
    id: "rest-assured", title: "REST Assured", kind: "TOOL", matches: /rest.?assured/i,
    description: "Failures of API tests in Java with REST Assured.",
    instructions: `- "1 expectation failed. Expected status code <X> but was <Y>": 401 or 403 is access, 404 the route or the data, 400 or 422 the request, 5xx the service. The body of the response decides.
- "JSON path ... doesn't match": give the path, the expected value and the actual one.
- "Response body doesn't match expectation" of a JSON schema: say which property or type changed. It is a contract change.
- "JsonParseException" or "Cannot parse content ... content-type text/html": the answer was a page, usually of a proxy, a login or an error 5xx.
- "Connection refused" or "UnknownHostException": RestAssured.baseURI, the port or the environment.
- "SSLHandshakeException" or "PKIX": certificates of the environment, not the test.
- baseURI, basePath and filters are static and shared: a class that changes them affects the others, above all in parallel.
- Public practice services (restful-booker and similar) reset their data: an id that no longer exists is TEST_DATA.`,
  },
  {
    id: "pytest", title: "Pytest", kind: "TOOL", matches: /py.?test/i,
    description: "Failures of Pytest and Pytest-BDD tests.",
    instructions: `- Lines that begin with "E" are the error, and "assert" shows the real values. Quote them.
- FAILED is an assertion or exception in the test; ERROR is usually a fixture or the setup: the test did not run.
- "fixture 'x' not found": a missing conftest.py, plugin or wrong name.
- "ImportError while importing test module" or "No module named": dependencies or PYTHONPATH. No test of that file ran.
- "collected 0 items": the path, the -k or -m filter, or the names of files and functions.
- A fixture with session or module scope that fails, or keeps changed state, affects every test that uses it.
- In parametrized tests, give the failing case between brackets: if only one fails, look at that data.
- "StepDefinitionNotFoundError" is of Pytest-BDD: the step has no definition.
- xfail and skip are not failures. XPASS strict is: the bug it waited for may be fixed.`,
  },
  {
    id: "appium", title: "Appium", kind: "TOOL", matches: /appium/i,
    description: "Failures of mobile tests with Appium.",
    instructions: `- "Could not start a new session" or "session not created": capabilities, the device, the driver (uiautomator2, xcuitest) or the server. No screen was tested: it is INFRASTRUCTURE or ENVIRONMENT.
- Connection refused on port 4723: the Appium server is not running.
- "Could not find a connected Android device" or "adb": the emulator or phone is not ready.
- App not installed or "Activity never started": the path of the app, the package or the first activity.
- NoSuchElement: check the context first (NATIVE_APP or WEBVIEW), then a permission dialog or the keyboard over the screen, then the locator.
- Prefer accessibility id to XPath: long XPath are slow and break with each version.
- "instrumentation process is not running" or a socket hang up in the middle: the driver or the app crashed. Look for the crash in the log.
- If it fails on only one device or version, say which one.`,
  },
];
