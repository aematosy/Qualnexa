#!/usr/bin/env bash
# Publishes test results (JUnit XML, Allure *-result.json, Cucumber JSON, Playwright JSON, optional report .zip)
# from a CI pipeline to Qualnexa.
#
#   QUALNEXA_URL=https://qualnexa.example QUALNEXA_TOKEN=qnx_... \
#     bash qualnexa-publish.sh "target/surefire-reports/*.xml" "allure-results/*-result.json"
#
# Required: QUALNEXA_URL, QUALNEXA_TOKEN (keep it in a masked CI secret).
# Optional: QUALNEXA_ENVIRONMENT, QUALNEXA_FRAMEWORK, QUALNEXA_ANALYZE=true (AI triage
# of failed runs), QUALNEXA_ARTIFACT=report.zip, QUALNEXA_EXTERNAL_ID, QUALNEXA_BRANCH,
# QUALNEXA_COMMIT, QUALNEXA_STRICT=true (fail when no result files are found).
#
# Branch, commit, build number, pipeline URL and a unique run id are read from
# GitHub Actions, GitLab CI, Jenkins or Azure Pipelines variables. The script
# exits non-zero only when the publication itself fails, never because tests failed.
set -uo pipefail
shopt -s nullglob; shopt -s globstar 2>/dev/null || true  # globstar needs bash 4+

log() { printf '[qualnexa] %s\n' "$*" >&2; }

if [[ -z "${QUALNEXA_URL:-}" || -z "${QUALNEXA_TOKEN:-}" ]]; then
  log "QUALNEXA_URL and QUALNEXA_TOKEN are required."
  exit 1
fi

provider="other"; branch=""; commit=""; build=""; pipeline_url=""; external_id=""
if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then
  provider="github"
  branch="${GITHUB_HEAD_REF:-${GITHUB_REF_NAME:-}}"
  commit="${GITHUB_SHA:-}"
  build="${GITHUB_RUN_NUMBER:-}"
  pipeline_url="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-}/actions/runs/${GITHUB_RUN_ID:-}"
  external_id="github-${GITHUB_RUN_ID:-}-${GITHUB_RUN_ATTEMPT:-1}-${GITHUB_JOB:-job}"
elif [[ "${GITLAB_CI:-}" == "true" ]]; then
  provider="gitlab"
  branch="${CI_COMMIT_REF_NAME:-}"
  commit="${CI_COMMIT_SHA:-}"
  build="${CI_PIPELINE_IID:-}"
  pipeline_url="${CI_JOB_URL:-${CI_PIPELINE_URL:-}}"
  external_id="gitlab-${CI_JOB_ID:-}"
elif [[ -n "${JENKINS_URL:-}" ]]; then
  provider="jenkins"
  branch="${BRANCH_NAME:-${GIT_BRANCH:-}}"; branch="${branch#origin/}"
  commit="${GIT_COMMIT:-}"
  build="${BUILD_NUMBER:-}"
  pipeline_url="${BUILD_URL:-}"
  external_id="jenkins-${JOB_NAME:-job}-${BUILD_NUMBER:-}"
elif [[ "${TF_BUILD:-}" == "True" ]]; then
  provider="azure"
  branch="${BUILD_SOURCEBRANCHNAME:-}"
  commit="${BUILD_SOURCEVERSION:-}"
  build="${BUILD_BUILDNUMBER:-}"
  external_id="azure-${BUILD_BUILDID:-}-${SYSTEM_JOBID:-}"
fi

if command -v git >/dev/null 2>&1 && git rev-parse --git-dir >/dev/null 2>&1; then
  [[ -z "$branch" ]] && branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  [[ -z "$commit" ]] && commit="$(git rev-parse HEAD 2>/dev/null || true)"
  commit_message="$(git log -1 --pretty=%s 2>/dev/null || true)"
else
  commit_message=""
fi

branch="${QUALNEXA_BRANCH:-$branch}"
commit="${QUALNEXA_COMMIT:-$commit}"
external_id="${QUALNEXA_EXTERNAL_ID:-$external_id}"
# Identifies this publication, so that trying again never records it twice.
[[ -z "$external_id" ]] && external_id="run-$(date +%s)-$$-${RANDOM}${RANDOM}"

patterns=("$@")
[[ ${#patterns[@]} -eq 0 ]] && patterns=("**/TEST-*.xml" "**/junit*.xml" "allure-results/*-result.json" "**/cucumber*.json" "**/playwright-report*.json" "test-results/results.json")

files=()
for pattern in "${patterns[@]}"; do
  for file in $pattern; do
    [[ "$file" == *node_modules/* ]] && continue
    [[ -f "$file" ]] && files+=("$file")
  done
done

if [[ ${#files[@]} -eq 0 ]]; then
  log "No result files matched: ${patterns[*]}"
  [[ "${QUALNEXA_STRICT:-}" == "true" ]] && exit 1
  exit 0
fi

args=(--silent --show-error --max-time 120 -X POST "${QUALNEXA_URL%/}/api/ingest/v1/executions")
add_field() { [[ -n "$2" ]] && args+=(--form-string "$1=$2"); return 0; }
add_field ciProvider "$provider"
add_field branch "$branch"
add_field commit "$commit"
add_field commitMessage "$commit_message"
add_field buildNumber "$build"
add_field pipelineUrl "$pipeline_url"
add_field externalId "$external_id"
add_field environment "${QUALNEXA_ENVIRONMENT:-}"
add_field framework "${QUALNEXA_FRAMEWORK:-}"
add_field analyze "${QUALNEXA_ANALYZE:-}"
for file in "${files[@]}"; do args+=(-F "file=@${file}"); done
[[ -n "${QUALNEXA_ARTIFACT:-}" && -f "${QUALNEXA_ARTIFACT}" ]] && args+=(-F "file=@${QUALNEXA_ARTIFACT}")

log "Publishing ${#files[@]} result file(s) from ${provider}${branch:+ (${branch}${commit:+ @ ${commit:0:7}})}..."

# A server that was asleep needs about a minute to start, so the waits add up to more than that.
read -r -a waits <<<"${QUALNEXA_RETRY_WAITS:-5 15 30 60 60}"
attempt=0
while :; do
  # The token goes through a header file descriptor so it never appears in the process list.
  response="$(curl "${args[@]}" -H @<(printf 'Authorization: Bearer %s\n' "$QUALNEXA_TOKEN") -w $'\n%{http_code}')" || true
  status="${response##*$'\n'}"
  body="${response%$'\n'*}"

  case "$status" in
    000|408|425|429|500|502|503|504) ;;
    *) break ;;
  esac
  [[ $attempt -ge ${#waits[@]} ]] && break

  log "Qualnexa is not answering yet (HTTP ${status}). Trying again in ${waits[$attempt]} s..."
  sleep "${waits[$attempt]}"
  attempt=$((attempt + 1))
done

if [[ "$status" == "000" ]]; then
  log "Could not reach ${QUALNEXA_URL}."
  exit 1
fi

if [[ "$status" == "200" || "$status" == "201" ]]; then
  log "Published (HTTP ${status}): ${body}"
  exit 0
fi

log "Publication failed (HTTP ${status}): ${body}"
exit 1
