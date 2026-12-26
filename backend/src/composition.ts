import {
  ProjectInspectionService,
} from "./core/inspection/project-inspection-service.js";

import {
  LocalPathSourceResolver,
} from "./sources/local-path-source-resolver.js";

import {
  LocalUploadSourceResolver,
} from "./sources/local-upload-source-resolver.js";

import {
  JavaRuntimeDetector,
} from "./adapters/runtimes/java-runtime-detector.js";

import {
  NodeRuntimeDetector,
} from "./adapters/runtimes/node-runtime-detector.js";

import {
  PythonRuntimeDetector,
} from "./adapters/runtimes/python-runtime-detector.js";

import {
  MavenBuildToolDetector,
} from "./adapters/build-tools/maven-build-tool-detector.js";

import {
  GradleBuildToolDetector,
} from "./adapters/build-tools/gradle-build-tool-detector.js";

import {
  NodeBuildToolDetector,
} from "./adapters/build-tools/node-build-tool-detector.js";

import {
  PythonBuildToolDetector,
} from "./adapters/build-tools/python-build-tool-detector.js";

import {
  SerenityFrameworkAdapter,
} from "./adapters/frameworks/serenity-framework-adapter.js";

import {
  KarateFrameworkAdapter,
} from "./adapters/frameworks/karate-framework-adapter.js";

import {
  PlaywrightFrameworkAdapter,
} from "./adapters/frameworks/playwright-framework-adapter.js";

import {
  PytestFrameworkAdapter,
} from "./adapters/frameworks/pytest-framework-adapter.js";

import {
  MavenExecutionProfileDetector,
} from "./adapters/execution/maven/maven-execution-profile-detector.js";

import {
  SerenityExecutionParameterResolver,
} from "./adapters/execution/serenity/serenity-execution-parameter-resolver.js";

import {
  KarateExecutionParameterResolver,
} from "./adapters/execution/karate/karate-execution-parameter-resolver.js";

import {
  MavenExecutionRecipeProvider,
} from "./adapters/execution/maven/maven-execution-recipe-provider.js";

import {
  MavenBuildCommandAdapter,
} from "./adapters/execution/maven/maven-build-command-adapter.js";

import {
  GradleExecutionRecipeProvider,
} from "./adapters/execution/gradle/gradle-execution-recipe-provider.js";

import {
  GradleBuildCommandAdapter,
} from "./adapters/execution/gradle/gradle-build-command-adapter.js";

import {
  PytestResultLinker,
} from "./results/catalog-links/pytest-result-linker.js";

import {
  PlaywrightResultLinker,
} from "./results/catalog-links/playwright-result-linker.js";

import {
  KarateResultLinker,
} from "./results/catalog-links/karate-result-linker.js";

import {
  CucumberResultLinker,
} from "./results/catalog-links/cucumber-result-linker.js";

import {
  PythonExecutionRecipeProvider,
} from "./adapters/execution/python/python-execution-recipe-provider.js";

import {
  PythonBuildCommandAdapter,
} from "./adapters/execution/python/python-build-command-adapter.js";

import {
  NodeExecutionRecipeProvider,
} from "./adapters/execution/node/node-execution-recipe-provider.js";

import {
  NodeBuildCommandAdapter,
} from "./adapters/execution/node/node-build-command-adapter.js";

import {
  KarateSelectionStrategy,
} from "./adapters/execution/karate/karate-selection-strategy.js";

import {
  CucumberSelectionStrategy,
} from "./adapters/execution/cucumber/cucumber-selection-strategy.js";

import {
  ExecutionService,
} from "./core/execution/execution-service.js";

import {
  JavaEnvironmentPreparer,
} from "./adapters/environment/java-environment-preparer.js";

import {
  NodeEnvironmentPreparer,
} from "./adapters/environment/node-environment-preparer.js";

import {
  PythonEnvironmentPreparer,
} from "./adapters/environment/python-environment-preparer.js";

import {
  toolsAreInstalled,
} from "./config/tools-dir.js";

import type {
  ProcessExecutor,
} from "./core/execution/contracts.js";

import {
  NodeProcessExecutor,
} from "./infrastructure/process/node-process-executor.js";

/** Reads a project: its framework, tools, tests and environments. */
export function createInspectionService(): ProjectInspectionService {
  return new ProjectInspectionService(
    [
      new LocalPathSourceResolver(),
      new LocalUploadSourceResolver(),
    ],

    [
      new JavaRuntimeDetector(),
      new NodeRuntimeDetector(),
      new PythonRuntimeDetector(),
    ],

    [
      new MavenBuildToolDetector(),
      new GradleBuildToolDetector(),
      new NodeBuildToolDetector(),
      new PythonBuildToolDetector(),
    ],

    [
      new SerenityFrameworkAdapter(),
      new KarateFrameworkAdapter(),
      new PlaywrightFrameworkAdapter(),
      new PytestFrameworkAdapter(),
    ],

    [
      new MavenExecutionProfileDetector(
        [
          new SerenityExecutionParameterResolver(),
          new KarateExecutionParameterResolver(),
        ],
      ),
    ],
  );
}

/** Runs a project on this machine, whatever its framework. */
export function createExecutionService(executor: ProcessExecutor = new NodeProcessExecutor()): ExecutionService {
  return new ExecutionService(
    [
      new MavenExecutionRecipeProvider(
        [
          new KarateSelectionStrategy(),
          new CucumberSelectionStrategy("serenity"),
          new CucumberSelectionStrategy("cucumber"),
        ],
      ),

      new GradleExecutionRecipeProvider(
        [
          new KarateSelectionStrategy(),
          new CucumberSelectionStrategy("serenity"),
          new CucumberSelectionStrategy("cucumber"),
        ],
      ),

      new NodeExecutionRecipeProvider(),
      new PythonExecutionRecipeProvider(),
    ],

    [
      new MavenBuildCommandAdapter(),
      new GradleBuildCommandAdapter(),
      new NodeBuildCommandAdapter(),
      new PythonBuildCommandAdapter(),
    ],

    executor,

    [
      new PytestResultLinker(),
      new PlaywrightResultLinker(),
      new KarateResultLinker(),
      new CucumberResultLinker(),
    ],

    undefined,

    toolsAreInstalled()
      ? [
          new JavaEnvironmentPreparer(),
          new NodeEnvironmentPreparer(),
          new PythonEnvironmentPreparer(),
        ]
      : [],
  );
}
