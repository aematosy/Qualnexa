# Agent ↔ engine, version 1

The Agent (Tauri) starts `node engine.mjs ipc` and speaks to it by its standard input and output. No port is opened. The two sides are `agent/app/src-tauri/src/ipc.rs` and `backend/src/runner/ipc-protocol.ts`; a change that one of them would not understand raises `protocolVersion` in both.

- One JSON per line, in UTF-8, ending in `\n`.
- The standard output of the engine has only messages. Its log goes to the standard error, which the Agent keeps in `engine.log`.
- The Agent asks one thing at a time. Each answer has in `replyTo` the `messageId` it answers.

| Field | | |
|---|---|---|
| `protocolVersion` | number | `1` |
| `messageId` | text | Unique for the one that sends it |
| `type` | text | One of those below |
| `timestamp` | text | ISO 8601, UTC |
| `replyTo` | text | Only in answers |
| `payload` | object | When the type has one |

## Agent → engine

| Type | Payload | Answer |
|---|---|---|
| `hello` | `{ agentVersion }` | `ready`. It is the first message |
| `version` | | `version` |
| `discover` | `{ root, path }` | `discovery.started`, then `discovery.completed` or `error` |
| `shutdown` | | `shutdown.complete`, and the engine ends |

`root` is the authorised folder; `path` is it or a folder inside it. Both are real paths.

## Engine → Agent

| Type | Payload |
|---|---|
| `ready` | `{ engineVersion }` |
| `version` | `{ engineVersion, nodeVersion, os, arch }` |
| `discovery.started` | `{ path }` |
| `discovery.completed` | `{ project: { name, path, frameworks: [{ id, name, version? }], runtimes: [{ type, version? }], buildTools: [{ type, version? }], tests: { total, groups: [{ framework, container, containers, test, tests }] } } }` |
| `error` | `{ code, message }` |
| `shutdown.complete` | |

| Code | When |
|---|---|
| `PROTOCOL_MISMATCH` | Another `protocolVersion`. The engine ends |
| `INVALID_MESSAGE` | It is not JSON, or something is missing |
| `UNKNOWN_TYPE` | The engine does not know that type |
| `NOT_READY` | Something came before `hello` |
| `BUSY` | Another folder is being read |
| `FOLDER_NOT_FOUND`, `NOT_A_FOLDER` | The folder cannot be read, or it is a file |
| `FOLDER_NOT_ALLOWED` | It is outside of `root`, it is not a real path, or a link inside leads out |
| `NO_FRAMEWORK` | Nothing known was found |
| `DISCOVERY_FAILED` | The discovery failed |

## Example

```json
{"protocolVersion":1,"messageId":"agent-1","type":"hello","timestamp":"2026-12-26T22:28:44.400Z","payload":{"agentVersion":"0.1.0"}}
{"protocolVersion":1,"messageId":"d58b0825","type":"ready","timestamp":"2026-12-26T22:28:44.417Z","replyTo":"agent-1","payload":{"engineVersion":"0.2.0"}}
```

## Beginning and end

- The Agent waits 30 s for `ready`, 120 s for a discovery and 5 s for the engine to end; then it ends it.
- When the input of the engine is closed, the engine ends. So it never stays after the Agent, also when the Agent is killed.
- When the output is closed, has something that is not a message, or has another version, the Agent shows the problem and offers Retry.
