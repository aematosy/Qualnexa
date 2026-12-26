import assert from "node:assert/strict";
import { resolve } from "node:path";

import {
  homedir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  test,
} from "node:test";

import {
  resolveMavenBuildDirectory,
} from "./maven-build-directory.js";

const root = "/projects/demo";

// Trimmed from the real Karate_v2_demo pom.xml.
const karatePom = `
<project>
  <groupId>demo.karate.v2</groupId>
  <artifactId>karate-v2-demo</artifactId>
  <version>1.0.0</version>
  <properties>
    <karate.version>2.1.2</karate.version>
    <build.dir>\${user.home}/.cache/maven-builds/\${project.artifactId}</build.dir>
  </properties>
  <dependencies>
    <dependency><artifactId>karate-junit6</artifactId><version>\${karate.version}</version></dependency>
  </dependencies>
  <build>
    <directory>\${build.dir}</directory>
    <testResources>
      <testResource><directory>src/test/resources</directory></testResource>
    </testResources>
  </build>
  <profiles>
    <profile><id>gatling</id><build><directory>elsewhere</directory></build></profile>
  </profiles>
</project>`;

test("resolves the real Karate and Serenity layouts", () => {
  assert.equal(resolveMavenBuildDirectory(karatePom, root), join(homedir(), ".cache/maven-builds/karate-v2-demo"));

  const serenityPom = karatePom
    .replace("karate-v2-demo", "screenplayDemo")
    .replace("<groupId>demo.karate.v2</groupId>", "<parent><artifactId>parent</artifactId></parent><groupId>com.screenplay</groupId>");
  assert.equal(resolveMavenBuildDirectory(serenityPom, root), join(homedir(), ".cache/maven-builds/screenplayDemo"));
});

test("default layout and resource directories are not build directories", () => {
  assert.equal(resolveMavenBuildDirectory("<project><artifactId>a</artifactId></project>", root), undefined);
  assert.equal(resolveMavenBuildDirectory("<project><build><directory>target</directory></build></project>", root), undefined);
  assert.equal(
    resolveMavenBuildDirectory("<project><build><resources><resource><directory>src/main/res</directory></resource></resources></build></project>", root),
    undefined,
  );
});

test("relative directories, basedir and env placeholders", () => {
  assert.equal(resolveMavenBuildDirectory("<project><build><directory>out/build</directory></build></project>", root), resolve("/projects/demo/out/build"));
  assert.equal(resolveMavenBuildDirectory("<project><build><directory>${project.basedir}/../shared</directory></build></project>", root), resolve("/projects/shared"));
  process.env.QUALNEXA_TEST_BUILD = "/tmp/qx-build";
  assert.equal(resolveMavenBuildDirectory("<project><build><directory>${env.QUALNEXA_TEST_BUILD}</directory></build></project>", root), resolve("/tmp/qx-build"));
});

test("unresolvable placeholders fall back to the project", () => {
  assert.equal(resolveMavenBuildDirectory("<project><build><directory>${from.parent}/x</directory></build></project>", root), undefined);
  assert.equal(
    resolveMavenBuildDirectory("<project><properties><a>${b}</a><b>${a}</b></properties><build><directory>${a}</directory></build></project>", root),
    undefined,
    "cycles stop",
  );
});
