/** The projects that the checks of whole runs use: small, and with a known result. */
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const examples = join(dirname(dirname(fileURLToPath(import.meta.url))), "examples");

const KARATE = {
  "src/test/java/demo/DemoTest.java": "package demo;\nimport com.intuit.karate.junit5.Karate;\nclass DemoTest { @Karate.Test Karate all() { return Karate.run().relativeTo(getClass()); } }\n",
  "src/test/java/demo/sums.feature": "Feature: sums\n\n  @smoke\n  Scenario: adds\n    * def a = 1 + 1\n    * match a == 2\n    * print 'JAVA', java.lang.System.getProperty('java.version')\n\n  Scenario: subtracts\n    * def b = 3 - 1\n    * match b == 2\n",
};

const WRITTEN = {
  "karate-maven": { ...KARATE, "pom.xml": `<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>demo</groupId><artifactId>demo</artifactId><version>1</version>
<properties><maven.compiler.release>17</maven.compiler.release><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties>
<dependencies><dependency><groupId>io.karatelabs</groupId><artifactId>karate-junit5</artifactId><version>1.5.1</version><scope>test</scope></dependency></dependencies>
<build><testResources><testResource><directory>src/test/java</directory><excludes><exclude>**/*.java</exclude></excludes></testResource></testResources><plugins><plugin><artifactId>maven-surefire-plugin</artifactId><version>3.5.2</version></plugin></plugins></build></project>
` },
  "karate-gradle": { ...KARATE, "settings.gradle": "rootProject.name = 'demo'\n", "build.gradle": `plugins { id 'java' }
java { toolchain { languageVersion = JavaLanguageVersion.of(21) } }
repositories { mavenCentral() }
dependencies { testImplementation 'io.karatelabs:karate-junit5:1.5.1' }
sourceSets { test { resources { srcDir file('src/test/java'); exclude '**/*.java' } } }
test { useJUnitPlatform(); testLogging.showStandardStreams = true }
` },
};

/** What a whole run of each one gives. */
export const EXPECTED = {
  "pytest-demo": { status: "FAILED", passed: 5, total: 7 },
  "playwright-demo": { status: "FAILED", passed: 4, total: 5 },
  "karate-maven": { status: "PASSED", passed: 2, total: 2 },
  "karate-gradle": { status: "PASSED", passed: 2, total: 2 },
};

export function createProject(name, folder) {
  const files = WRITTEN[name];
  if (!files) {
    cpSync(join(examples, name), folder, { recursive: true, filter: (path) => !["node_modules", ".venv"].includes(basename(path)) });
    return;
  }
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), content);
  }
}
