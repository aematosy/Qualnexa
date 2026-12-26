import static io.gatling.javaapi.core.CoreDsl.*;
import static io.gatling.javaapi.http.HttpDsl.*;

import io.gatling.javaapi.core.*;
import io.gatling.javaapi.http.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.regex.*;
import java.util.stream.*;

/** The visit of perf/k6.js, for Gatling. */
public class VisitSimulation extends Simulation {
  private static final int USERS = Integer.parseInt(System.getenv("USERS"));
  private static final int SECONDS = Integer.parseInt(System.getenv("SECONDS"));
  private static final String REPORT = "<testsuite name=\"load\" tests=\"2\" time=\"1\"><testcase classname=\"load\" name=\"one\" time=\"0.5\"/><testcase classname=\"load\" name=\"two\" time=\"0.5\"/></testsuite>";

  /** The lists of data.json hold only plain identifiers. */
  private static Iterator<Map<String, Object>> list(String name, String as) {
    try {
      Matcher found = Pattern.compile("\"" + name + "\":\\[([^\\]]*)\\]").matcher(Files.readString(Path.of(System.getenv("DATA"))));
      found.find();
      List<String> values = Arrays.stream(found.group(1).split(",")).map(value -> value.replace("\"", "")).toList();
      return Stream.iterate(0, index -> index + 1).map(index -> Map.<String, Object>of(as, values.get(index % values.size()))).iterator();
    } catch (java.io.IOException error) {
      throw new IllegalStateException(error);
    }
  }

  private static ChainBuilder get(String name, String path) {
    return exec(http(name).get(path).header("Cookie", "qnx_session=#{session}").check(status().is(200)));
  }

  private static ChainBuilder think() {
    return pause(Duration.ofSeconds(1), Duration.ofSeconds(3));
  }

  private final ScenarioBuilder people = scenario("people").feed(list("sessions", "session")).during(SECONDS + 15).on(
      get("session", "/api/auth/me"), get("projects", "/api/projects"), get("dashboard", "/api/analytics/dashboard?days=30&tzOffsetMinutes=300"), think(),
      get("history", "/api/executions?limit=25"), get("filters", "/api/executions/facets"), think(),
      feed(list("runs", "run")), get("run", "/api/executions/jobs/#{run}"), think(),
      get("reports", "/api/analytics/reports?days=30&tzOffsetMinutes=300"), think());

  private final ScenarioBuilder pipelines = scenario("pipelines").feed(list("tokens", "token")).exec(
      http("publish").post("/api/ingest/v1/executions").header("Authorization", "Bearer #{token}").formParam("branch", "main")
          .bodyPart(StringBodyPart("file", REPORT).fileName("junit.xml").contentType("application/xml")).asMultipartForm().check(status().is(201)));

  {
    setUp(
        people.injectOpen(rampUsers(USERS).during(15)),
        pipelines.injectOpen(nothingFor(15), constantUsersPerSec(1).during(SECONDS))
    ).protocols(http.baseUrl(System.getenv("URL"))).maxDuration(SECONDS + 15);
  }
}
