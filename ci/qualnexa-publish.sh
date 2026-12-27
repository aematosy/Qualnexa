#!/usr/bin/env bash
# Publishes test results (JUnit XML, Allure *-result.json, Cucumber JSON, Playwright JSON, optional report .zip)
# from a CI pipeline to Qualnexa, together with the HTML report the framework wrote.
#
#   QUALNEXA_URL=https://qualnexa.example QUALNEXA_TOKEN=qnx_... \
#     bash qualnexa-publish.sh "target/surefire-reports/*.xml" "allure-results/*-result.json"
#
# Required: QUALNEXA_URL, QUALNEXA_TOKEN (keep it in a masked CI secret).
# Optional: QUALNEXA_ENVIRONMENT, QUALNEXA_FRAMEWORK, QUALNEXA_ANALYZE=true (AI triage
# of failed runs), QUALNEXA_ARTIFACT=<folder, .html or .zip of the report; "none" sends
# no report; when it is not set, the usual folders are looked up>, QUALNEXA_EXTERNAL_ID, QUALNEXA_BRANCH,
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

# --- The HTML report: optional, so nothing here can stop the publication.

max_bytes=$((48 * 1024 * 1024))  # Qualnexa takes 50 MB per publication.
size_of() { local bytes; bytes="$(wc -c <"$1" 2>/dev/null)" || bytes=0; echo $((bytes)); }
sent_bytes=0
for file in "${files[@]}"; do sent_bytes=$((sent_bytes + $(size_of "$file"))); done

work_dir=""
trap '[[ -n "$work_dir" ]] && rm -rf "$work_dir"' EXIT

# zip_report <path> <zip>: with the first tool this machine has.
zip_report() {
  local parent name
  parent="$(cd "$(dirname "$1")" && pwd)" || return 1
  name="$(basename "$1")"
  if command -v zip >/dev/null 2>&1; then (cd "$parent" && zip -qr "$2" "$name")
  elif command -v python3 >/dev/null 2>&1; then (cd "$parent" && python3 -m zipfile -c "$2" "$name")
  elif command -v jar >/dev/null 2>&1; then (cd "$parent" && jar cMf "$2" "$name")
  else log "The report was not sent: zip, python3 or jar is needed to pack it."; return 1
  fi
}

add_report() {
  local source="${1%/}" file bytes
  file="$source"
  if [[ ! "$source" == *.zip ]]; then
    [[ -z "$work_dir" ]] && { work_dir="$(mktemp -d)" || return 0; }
    file="$work_dir/$(basename "$source").zip"
    zip_report "$source" "$file" >&2 || return 0
  fi
  bytes="$(size_of "$file")"
  if ((sent_bytes + bytes > max_bytes)); then
    log "The report ${source} was not sent: it is too large ($((bytes / 1024 / 1024)) MB; 48 MB at most with the results)."
    return 0
  fi
  sent_bytes=$((sent_bytes + bytes))
  args+=(-F "file=@${file}")
  log "Report: ${source} ($((bytes / 1024)) KB)"
}

if [[ "${QUALNEXA_ARTIFACT:-}" == "none" ]]; then
  :
elif [[ -n "${QUALNEXA_ARTIFACT:-}" ]]; then
  if [[ -e "${QUALNEXA_ARTIFACT}" ]]; then add_report "${QUALNEXA_ARTIFACT}"; else log "The report ${QUALNEXA_ARTIFACT} does not exist: only the results are sent."; fi
else
  for folder in target/karate-reports build/karate-reports playwright-report target/site/serenity build/reports/serenity target/cucumber-reports build/cucumber-reports allure-report mochawesome-report target/reports cypress/reports report.html; do
    if [[ -f "$folder" || -n "$(find "$folder" -name '*.html' 2>/dev/null | head -n 1)" ]]; then add_report "$folder"; break; fi
  done
fi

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
