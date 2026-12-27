import {
  workspaceOf,
} from "./auth-guard.js";

import type { RunnerService } from "../core/runners/runner-service.js";
import type {
  FastifyInstance,
} from "fastify";

import {
  z,
} from "zod";

import {
  getProject,
  saveProject,
} from "../core/project/project-store.js";

import type {
  ProjectInspectionService,
} from "../core/inspection/project-inspection-service.js";

import {
  ExamplesConflictError,
  ExamplesValidationError,
  readTestSource,
  saveExamples,
} from "../adapters/source/test-source-reader.js";

const saveExamplesSchema =
  z.object({
    testId: z.string().min(1),
    examplesLine: z.number().int().positive(),
    version: z.string().min(1),
    rows: z.array(z.array(z.union([z.string(), z.number()]).transform(String))),
  });

const querySchema =
  z.object({
    testId:
      z.string()
        .min(1),
  });

/** GET /api/projects/:id/tests/source?testId=… — the source of one catalog test. */
export async function testSourceRoutes(
  app: FastifyInstance,
  inspectionService: ProjectInspectionService,
  runners?: RunnerService,
): Promise<void> {

  // PUT /api/projects/:id/tests/examples — edit the rows of an Examples table
  // (in the feature file, or in the CSV / Excel file it reads).
  app.put(
    "/api/projects/:id/tests/examples",
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = saveExamplesSchema.safeParse(request.body);

      if (!parsed.success) {
        return reply.code(400).send({ message: "testId, examplesLine, version and rows are required." });
      }

      const project = await getProject(workspaceOf(request), id);
      const test = project?.testCatalog.containers
        .flatMap((container) => container.tests)
        .find((candidate) => candidate.id === parsed.data.testId);

      if (!project || !test) {
        return reply.code(404).send({ message: "Project or test not found." });
      }

      try {
        const saved = await saveExamples(project.source.location, test, parsed.data);

        // A feature file changed: its other scenarios may have moved, so the
        // catalog (ids are path:line) is rebuilt from disk.
        const updatedProject =
          saved.origin === "inline"
            ? await saveProject(workspaceOf(request), await inspectionService.inspect(project.name, project.source))
            : project;

        request.log.info({ projectId: id, file: saved.file }, "Examples data saved");

        return {
          file: saved.file,
          project: updatedProject,
          source: await readTestSource(project.source.location, test),
        };
      } catch (error) {
        if (error instanceof ExamplesConflictError) {
          return reply.code(409).send({ message: error.message });
        }

        if (error instanceof ExamplesValidationError) {
          return reply.code(422).send({ message: error.message });
        }

        return reply.code(500).send({
          message: error instanceof Error ? `Unable to save the data: ${error.message}` : "Unable to save the data.",
        });
      }
    },
  );

  app.get(
    "/api/projects/:id/tests/source",
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = querySchema.safeParse(request.query);

      if (!parsed.success) {
        return reply.code(400).send({ message: "testId is required." });
      }

      const project = await getProject(workspaceOf(request), id);

      if (!project) {
        return reply.code(404).send({ message: "Project not found." });
      }

      const test =
        project.testCatalog.containers
          .flatMap((container) => container.tests)
          .find((candidate) => candidate.id === parsed.data.testId);

      if (!test) {
        return reply.code(404).send({ message: "Test not found in the project's catalog." });
      }

      if (project.source.type === "RUNNER" && runners) {
        // Its code, only for whoever may run it.
        if (!await runners.mayRun(project, request.account?.role)) {
          return reply.code(403).send({ code: "forbidden", message: "Only administrators can see the tests of this project." });
        }
        const { source, problem } = await runners.readTest(project, test.id);
        return source ? reply.header("Cache-Control", "no-store").send(source) : reply.code(409).send({ message: problem });
      }

      try {
        return await readTestSource(project.source.location, test);
      } catch (error) {
        return reply.code(422).send({
          message:
            error instanceof Error
              ? `Unable to read the test source: ${error.message}`
              : "Unable to read the test source.",
        });
      }
    },
  );
}
