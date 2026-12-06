import type {
  FastifyInstance,
} from "fastify";

import {
  z,
} from "zod";

import {
  getProject,
} from "../core/project/project-store.js";

import {
  readTestSource,
} from "../adapters/source/test-source-reader.js";

const querySchema =
  z.object({
    testId:
      z.string()
        .min(1),
  });

/** GET /api/projects/:id/tests/source?testId=… — the source of one catalog test. */
export async function testSourceRoutes(
  app: FastifyInstance,
): Promise<void> {

  app.get(
    "/api/projects/:id/tests/source",
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = querySchema.safeParse(request.query);

      if (!parsed.success) {
        return reply.code(400).send({ message: "testId is required." });
      }

      const project = getProject(id);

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
