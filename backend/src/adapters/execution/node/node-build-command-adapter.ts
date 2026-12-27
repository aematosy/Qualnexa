import type {
  BuildCommandAdapter,
} from "../../../core/execution/contracts.js";

import type {
  BuildInvocation,
  ProcessSpecification,
} from "../../../core/execution/model.js";

import type {
  ProjectManifest,
} from "../../../core/project/model.js";

const NODE_PACKAGE_MANAGERS = [
  "NPM",
  "PNPM",
  "YARN",
] as const;

export class NodeBuildCommandAdapter
implements BuildCommandAdapter {

  supports(
    project: ProjectManifest,
  ): boolean {

    return project.buildTools.some(
      (buildTool) =>
        NODE_PACKAGE_MANAGERS.includes(
          buildTool.type.toUpperCase() as typeof NODE_PACKAGE_MANAGERS[number],
        ),
    );
  }

  createProcessSpecification(
    project: ProjectManifest,
    invocation: BuildInvocation,
  ): ProcessSpecification {

    // A script of Qualnexa: npx only runs programs of packages.
    const resolved = resolvePackageManager(project);
    const manager =
      resolved.executable === "npx" && invocation.arguments[0] === "node"
        ? { executable: "node", baseArguments: [] }
        : resolved;

    return {
      executable:
        manager.executable,

      arguments: [
        ...manager.baseArguments,
        ...(manager.executable === "node" ? invocation.arguments.slice(1) : invocation.arguments),
      ],

      workingDirectory:
        project.source.location,

      environment: {
        ...(invocation.environment ?? {}),
      },
    };
  }
}

function resolvePackageManager(
  project: ProjectManifest,
): {
  executable: string;
  baseArguments: string[];
} {

  const buildTool =
    project.buildTools.find(
      (candidate) =>
        NODE_PACKAGE_MANAGERS.includes(
          candidate.type.toUpperCase() as typeof NODE_PACKAGE_MANAGERS[number],
        ),
    );

  switch (
    buildTool?.type.toUpperCase()
  ) {
    case "PNPM":
      return {
        executable: "pnpm",
        baseArguments: [
          "exec",
        ],
      };

    case "YARN":
      return {
        executable: "yarn",
        // `yarn exec` of Yarn 1 keeps for itself the options meant for the test tool.
        baseArguments: [
          "run",
        ],
      };

    default:
      return {
        executable: "npx",
        baseArguments: [
          "--no-install",
        ],
      };
  }
}
