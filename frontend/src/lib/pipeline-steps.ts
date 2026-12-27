/**
 * What to write in a pipeline so that its results reach Qualnexa. Pure
 * functions: the screen shows them, tests cover them.
 */
export type Provider = "github" | "gitlab" | "jenkins" | "other";
export type Tool = "maven" | "gradle" | "playwright" | "cypress" | "pytest" | "any";

export const PROVIDERS: { id: Provider; name: string; detail: string }[] = [
  { id: "github", name: "GitHub Actions", detail: "A workflow in .github" },
  { id: "gitlab", name: "GitLab CI", detail: "A job in .gitlab-ci.yml" },
  { id: "jenkins", name: "Jenkins", detail: "A step in the Jenkinsfile" },
  { id: "other", name: "Another one", detail: "Azure, Bitbucket, a script" },
];

export const TOOLS: Record<Tool, { name: string; command: string; results: string }> = {
  maven: { name: "Maven (Karate, Serenity, Selenium, REST Assured)", command: "mvn test", results: '"target/**/TEST-*.xml"' },
  gradle: { name: "Gradle", command: "./gradlew test", results: '"build/test-results/**/*.xml"' },
  playwright: { name: "Playwright", command: "PLAYWRIGHT_JUNIT_OUTPUT_NAME=results/junit.xml npx playwright test --reporter=junit,html", results: '"results/*.xml"' },
  cypress: { name: "Cypress", command: "npx cypress run --reporter junit --reporter-options mochaFile=results/junit-[hash].xml", results: '"results/*.xml"' },
  pytest: { name: "Pytest", command: "pytest --junitxml=results/junit.xml", results: '"results/*.xml"' },
  any: { name: "Another tool, with JUnit, Allure or Cucumber results", command: "./run-tests.sh", results: "" },
};

export function toolOf(project: { frameworks: { id: string }[]; buildTools: { type: string }[] }): Tool {
  const ids = project.frameworks.map((framework) => framework.id);
  if (project.buildTools.some((tool) => tool.type.toUpperCase() === "GRADLE")) return "gradle";
  if (project.buildTools.some((tool) => tool.type.toUpperCase() === "MAVEN") || ids.some((id) => ["karate", "serenity", "junit", "testng"].includes(id))) return "maven";
  return (["playwright", "cypress", "pytest"] as const).find((id) => ids.includes(id)) ?? "any";
}

/** Letters that need no quotes in any of the files. */
export const cleanEnvironment = (value: string) => value.replace(/[^\w.-]/g, "").slice(0, 40);

export interface Step { file: string; code: string }

export function pipelineStep(provider: Provider, tool: Tool, baseUrl: string, environment: string): Step {
  const { command, results } = TOOLS[tool];
  const get = 'curl -fsSL --retry 5 "$QUALNEXA_URL/api/ingest/qualnexa-publish.sh" -o qualnexa-publish.sh';
  const send = `bash qualnexa-publish.sh${results && ` ${results}`}`;
  const where = cleanEnvironment(environment);

  switch (provider) {
    case "github":
      return { file: ".github/workflows/tests.yml", code: `      - name: Run the tests
        run: ${command}

      - name: Send the results to Qualnexa
        if: always()
        shell: bash
        env:
          QUALNEXA_URL: ${baseUrl}
          QUALNEXA_TOKEN: \${{ secrets.QUALNEXA_TOKEN }}${where && `
          QUALNEXA_ENVIRONMENT: "${where}"`}
        run: |
          ${get}
          ${send}` };
    case "gitlab":
      return { file: ".gitlab-ci.yml", code: `tests:
  variables:
    QUALNEXA_URL: ${baseUrl}${where && `
    QUALNEXA_ENVIRONMENT: "${where}"`}
  script:
    - ${command}
  after_script:
    - ${get}
    - ${send}` };
    case "jenkins":
      return { file: "Jenkinsfile", code: `stage('Tests') {
  steps {
    sh '${command}'
  }
  post {
    always {
      withCredentials([string(credentialsId: 'QUALNEXA_TOKEN', variable: 'QUALNEXA_TOKEN')]) {
        sh '''
          export QUALNEXA_URL=${baseUrl}${where && ` QUALNEXA_ENVIRONMENT=${where}`}
          ${get}
          ${send}
        '''
      }
    }
  }
}` };
    case "other":
      return { file: "Any script with bash, after the tests", code: `# QUALNEXA_TOKEN comes from the secrets of your pipeline
export QUALNEXA_URL=${baseUrl}${where && ` QUALNEXA_ENVIRONMENT=${where}`}
${get}
${send}` };
  }
}

/** Where the key is kept. `link` opens that page when the repository is known. */
export function secretPlace(provider: Provider, repository?: string): { path: string[]; link?: string } {
  switch (provider) {
    case "github": return {
      path: ["Your repository", "Settings", "Secrets and variables", "Actions", "New repository secret"],
      ...(repository && /^[\w.-]+\/[\w.-]+$/.test(repository) ? { link: `https://github.com/${repository}/settings/secrets/actions/new` } : {}),
    };
    case "gitlab": return { path: ["Your project", "Settings", "CI/CD", "Variables", "Add variable, masked"] };
    case "jenkins": return { path: ["Manage Jenkins", "Credentials", "Add credentials", "Secret text"] };
    case "other": return { path: ["The secrets of your pipeline"] };
  }
}

export type PipelineState = "RECEIVING" | "WAITING" | "NOT_CONNECTED";

export function stateOf(integration?: { activeKeys: number; keyUsed: boolean; last?: unknown }): PipelineState {
  if (!integration?.activeKeys) return "NOT_CONNECTED";
  return integration.last && integration.keyUsed ? "RECEIVING" : "WAITING";
}
