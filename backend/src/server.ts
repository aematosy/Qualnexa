try {
  process.loadEnvFile();
} catch {
  // No .env file present; rely on externally provided environment variables.
}

import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import cookie from "@fastify/cookie";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  filesystemRoutes,
} from "./api/filesystem-routes.js";

import {
  oauthRoutes,
} from "./api/oauth-routes.js";

import {
  allowedOrigins,
  installAuthGuard,
  redactUrl,
} from "./api/auth-guard.js";

import {
  clientIp,
  installHostedGuard,
} from "./api/hosted-guard.js";

import {
  webRoutes,
} from "./api/web-routes.js";

import {
  applyHostedDefaults,
  hostedProblems,
  isHosted,
} from "./config/hosted.js";

import {
  dailyBackup,
} from "./core/storage/backup.js";

import {
  authRoutes,
} from "./api/auth-routes.js";

import {
  teamRoutes,
} from "./api/team-routes.js";

import {
  settingsConfigRoutes,
} from "./api/settings-config-routes.js";

import {
  AccountService,
} from "./core/accounts/account-service.js";

import {
  NotificationService,
} from "./core/notifications/notification-service.js";

import {
  onExecutionFinished,
} from "./core/execution/execution-events.js";

import {
  notificationRoutes,
} from "./api/notification-routes.js";

import {
  secretKey,
} from "./core/settings/secret-box.js";

import {
  projectRoutes,
} from "./api/project-routes.js";

import {
  uploadRoutes,
} from "./api/upload-routes.js";

import {
  executionRoutes,
} from "./api/execution-routes.js";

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
  MAX_UPLOAD_FILE_COUNT,
  MAX_UPLOAD_FILE_SIZE_BYTES,
} from "./config/upload-limits.js";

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
  ingestRoutes,
} from "./api/ingest-routes.js";

import {
  IngestionService,
} from "./core/ingestion/ingestion-service.js";

import {
  aiRoutes,
} from "./api/ai-routes.js";

import {
  AiService,
} from "./core/ai/ai-service.js";

import {
  recoverInterruptedAiWork,
} from "./core/ai/ai-store.js";

import {
  testSourceRoutes,
} from "./api/test-source-routes.js";

import {
  analyticsRoutes,
} from "./api/analytics-routes.js";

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
  NodeProcessExecutor,
} from "./infrastructure/process/node-process-executor.js";

import {
  reportRoutes,
} from "./api/report-routes.js";

import {
  environmentRoutes,
} from "./api/environment-routes.js";
import {
  dataDirectory,
} from "./config/data-dir.js";
import {
  databaseTarget,
} from "./config/database-target.js";
import {
  closeDatabase,
  DatabaseUnavailableError,
  openDatabase,
} from "./infrastructure/persistence/database.js";
import {
  countUsers,
} from "./core/accounts/account-store.js";
import {
  storageTarget,
} from "./config/storage-target.js";
import {
  configureRemoteStore,
} from "./core/storage/execution-files.js";
import {
  storeFinishedExecution,
  SWEEP_INTERVAL_MS,
  sweepStorage,
} from "./core/storage/storage-keeper.js";
import {
  StorageRejectedError,
  StorageUnavailableError,
} from "./infrastructure/storage/file-store.js";
import {
  S3FileStore,
} from "./infrastructure/storage/s3-file-store.js";
import {
  flushAllLogs,
} from "./core/execution/execution-log-store.js";
import {
  pendingExecutionWrites,
  recoverInterruptedExecutions,
} from "./core/execution/execution-store.js";

import {
  executionPreferencesRoutes,
} from "./api/execution-preferences-routes.js";

import {
  settingsRoutes,
} from "./api/settings-routes.js";

// Published on the internet: with something missing it is better not to start.
const hosted = isHosted();

if (hosted) {
  applyHostedDefaults();

  const problems = hostedProblems();

  if (problems.length > 0) {
    console.error(`Qualnexa cannot be published yet:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    process.exit(1);
  }
}

// Server configuration
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? "127.0.0.1";

const app =
  Fastify({
    logger: {
      serializers: {
        // One-time tokens travel in some auth URLs: never write them to logs.
        req: (request) => ({
          method: request.method,
          url: redactUrl(request.url),
          host: request.host,
          remoteAddress: clientIp(request),
        }),
      },
    },
  });

// Persistence must be ready before any route can read or write data, and
// executions interrupted by a previous stop must not stay RUNNING forever.
try {
  const target =
    databaseTarget();

  await openDatabase(
    target,
  );

  const recovered =
    await recoverInterruptedExecutions();

  const recoveredAiWork =
    await recoverInterruptedAiWork();

  app.log.info(
    {
      database: "url" in target ? "server" : "embedded",
      recoveredExecutions: recovered,
      recoveredAiWork,
    },
    "persistence ready",
  );

  if (existsSync(join(dataDirectory(), "qualnexa.db")) && await countUsers() === 0) {
    app.log.warn(
      "there is a qualnexa.db from an earlier version: stop the backend and run `npm --prefix backend run import:sqlite` to bring its accounts and projects",
    );
  }
} catch (error) {
  app.log.error(
    {
      err: error instanceof DatabaseUnavailableError ? error.cause : error,
    },
    "unable to open the Qualnexa database; check DATABASE_URL, or QUALNEXA_DATA_DIR when it is not set",
  );

  process.exit(1);
}

// Reports, evidence and archived logs: an S3-compatible service when it is
// configured, the data directory otherwise.
try {
  const target =
    storageTarget();

  if (target) {
    const store =
      new S3FileStore(target);

    configureRemoteStore(store);
    await store.check();
  }

  app.log.info({ files: target ? "s3" : "data directory" }, "file storage ready");
} catch (error) {
  if (error instanceof StorageUnavailableError && !(error instanceof StorageRejectedError)) {
    // It may come back: files wait on this machine meanwhile.
    app.log.warn({ reason: error.reason }, "the file storage does not answer; new files wait in the data directory");
  } else {
    app.log.error(
      { reason: error instanceof StorageRejectedError ? error.reason : error instanceof Error ? error.message : "unknown" },
      "the file storage cannot be used; check the QUALNEXA_S3_* variables",
    );

    process.exit(1);
  }
}

// The master key for secrets saved from Settings (created on first start).
secretKey();

const accountService =
  new AccountService();

// First, so that every answer carries its security headers.
if (hosted) await webRoutes(app);

await app.register(
  cors,
  {
    // Only the Qualnexa frontend may call the API with credentials.
    origin: async (origin: string | undefined) =>
      !origin || allowedOrigins(await accountService.config()).includes(origin),
    credentials: true,
  },
);

await app.register(
  cookie,
);

// Every /api route needs a session except the public ones (auth, ingest).
installAuthGuard(
  app,
  accountService,
);

if (hosted) {
  installHostedGuard(app);
}

await app.register(
  multipart,
  {
    limits: {
      fileSize:
        MAX_UPLOAD_FILE_SIZE_BYTES,

      files:
        MAX_UPLOAD_FILE_COUNT,
    },
  },
);

const inspectionService =
  new ProjectInspectionService(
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

const executionService =
  new ExecutionService(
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

    new NodeProcessExecutor(),

    [
      new PytestResultLinker(),
      new PlaywrightResultLinker(),
      new KarateResultLinker(),
      new CucumberResultLinker(),
    ],
  );

await authRoutes(
  app,
  accountService,
);

await oauthRoutes(
  app,
  accountService,
);

await teamRoutes(
  app,
  accountService,
);

app.get(
  "/api/platform/status",
  async () => ({
    name:
      "Test Automation Execution Platform",

    status:
      "UP",

    ...(hosted ? {} : {
      runtime: {
        type:
          "NODE",

        version:
          process.version,
      },
    }),
  }),
);

await app.register(
  filesystemRoutes,
);

await projectRoutes(
  app,
  inspectionService,
);

await uploadRoutes(
  app,
  inspectionService,
);

await executionRoutes(
  app,
  executionService,
);

await reportRoutes(app);

await environmentRoutes(
  app,
);

await executionPreferencesRoutes(
  app,
);

await settingsRoutes(
  app,
);

await analyticsRoutes(
  app,
);

await testSourceRoutes(
  app,
  inspectionService,
);

const aiService =
  new AiService();

await aiRoutes(
  app,
  aiService,
);

await settingsConfigRoutes(
  app,
  accountService,
  aiService,
);

// Notifications: every finished execution (local or CI) is evaluated in the background.
const notificationService =
  new NotificationService({
    ai: aiService,
  });

onExecutionFinished(
  (job) => notificationService.handleExecutionFinished(job).then(() => undefined),
);

onExecutionFinished(storeFinishedExecution);

await notificationRoutes(
  app,
  notificationService,
);

await ingestRoutes(
  app,
  new IngestionService(
    [
      new PytestResultLinker(),
      new PlaywrightResultLinker(),
      new KarateResultLinker(),
      new CucumberResultLinker(),
    ],
    aiService,
  ),
);

try {
  await app.listen({
    port,
    host,
  });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

/** Retries what is pending, archives earlier logs and applies the retention. */
async function sweep(): Promise<void> {
  const problem = await sweepStorage();
  if (problem) app.log.warn({ reason: problem.reason }, "some files or logs could not be stored; trying again later");

  if (hosted) {
    const backup = await dailyBackup();
    if (backup.problem) app.log.warn({ reason: backup.problem }, "the daily backup could not be stored; trying again later");
  }
}

void sweep();
setInterval(() => void sweep(), SWEEP_INTERVAL_MS).unref();

const STOP_TIMEOUT_MS = 5_000;
let stopping = false;

/** Stores what is only in memory and closes the database before leaving. */
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;

  const limit = new Promise<void>((resolve) => {
    setTimeout(resolve, STOP_TIMEOUT_MS).unref();
  });

  await Promise.race([app.close().catch(() => undefined), limit]);
  await Promise.race([flushAllLogs().then(pendingExecutionWrites), limit]);
  await Promise.race([closeDatabase().catch(() => undefined), limit]);
  process.exit(0);
}

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
