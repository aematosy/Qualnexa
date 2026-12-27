# Agent ↔ engine, version 2

The Agent (Tauri) starts `node engine.mjs ipc` and speaks to it by its standard input and output. No port is opened. The two sides are `agent/app/src-tauri/src/ipc.rs` and `backend/src/runner/ipc-protocol.ts`; a change that one of them would not understand raises `protocolVersion` in both.

- One JSON per line, in UTF-8, ending in `\n`.
- The standard output of the engine has only messages. Its log goes to the standard error, which the Agent keeps in `engine.log`.
- Each answer has in `replyTo` the `messageId` it answers. What the engine says without being asked has none.

| Field | | |
|---|---|---|
| `protocolVersion` | number | `2` |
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
| `work.start` | `{ server, token, directory }` | Nothing, or `error`. Then `work.state` each time it changes |
| `work.stop` | | Nothing |
| `folder.chosen` | `{ id, path?, problem? }` | Nothing. It is the answer to `folder.needed`; without `path`, the person closed the window |
| `shutdown` | | `shutdown.complete`, and the engine ends |

`token` is the credential of this computer: the engine keeps it only in memory, and it is in no file, argument, environment nor log. The same one again changes nothing; another one replaces it. `directory` is where the engine keeps the folders that were chosen (`config.json`) and what it runs. `path` is a real path, and the engine checks it again.

## Engine → Agent

| Type | Payload |
|---|---|
| `ready` | `{ engineVersion }` |
| `version` | `{ engineVersion, nodeVersion, os, arch }` |
| `work.state` | `{ status: WORKING or STOPPED, projects: [name], running?, message? }` |
| `folder.needed` | `{ id }` |
| `error` | `{ code, message }` |
| `shutdown.complete` | |

| Code | When |
|---|---|
| `PROTOCOL_MISMATCH` | Another `protocolVersion`. The engine ends |
| `INVALID_MESSAGE` | It is not JSON, or something is missing |
| `UNKNOWN_TYPE` | The engine does not know that type |
| `NOT_READY` | Something came before `hello` |
| `CANNOT_WORK` | The address or the folder of `work.start` cannot be used |

## Example

```json
{"protocolVersion":2,"messageId":"agent-1","type":"hello","timestamp":"2026-12-26T22:28:44.400Z","payload":{"agentVersion":"0.3.0"}}
{"protocolVersion":2,"messageId":"d58b0825","type":"ready","timestamp":"2026-12-26T22:28:44.417Z","replyTo":"agent-1","payload":{"engineVersion":"0.3.0"}}
```

## Beginning and end

- The Agent waits 30 s for `ready` and 9 s for the engine to end; then it ends it.
- With `shutdown`, or when its input is closed, the engine cancels what it runs, tells Qualnexa and ends. So it never stays after the Agent, also when the Agent is killed.
- When the output is closed, has something that is not a message, or has another version, the Agent shows the problem and offers Retry.
