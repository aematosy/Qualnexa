# Agent and Qualnexa, version 1

How the Agent is connected to a published Qualnexa. The Agent always calls (`POST <server>/api/runner/v1/…`, JSON); nothing calls it. The types are in `backend/src/core/runners/protocol.ts`, and the client in `app/src-tauri/src/cloud.rs`.

## Pairing

1. The Agent makes a credential, `qnr_<prefix>_<secret>`, and asks with only its prefix and SHA-256.
2. It opens `<server>/#/pair/<pairingId>` in the browser. The part after `#` is not sent to any server.
3. An administrator with a session sees the computer and presses Allow. The computer is saved with that hash.
4. The Agent, which was asking each 2 seconds, keeps the credential in the safe place of the system.

The credential never travels in an address nor in an answer. The `pairingId` only shows the request: knowing it allows nothing without an administrator, and does not give the credential. A request lasts 5 minutes, is answered once, and only the Agent that made it can ask for it or cancel it. The requests are in the memory of the server: if it starts again, the Agent says `Pairing expired`.

| Route | Who | Body | Answer |
|---|---|---|---|
| `POST pairings` | no one yet | device, `prefix`, `hash`, `request` (optional: made by the page that opened the Agent, that finds this request with it) | `201 {id, expiresAt}` |
| `POST pairings/:id/status` | the credential asked for | | `{status}`: `PENDING`, `AUTHORIZED`, `DENIED`, `EXPIRED` |
| `POST pairings/:id/cancel` | the credential asked for | | `{ok}` |
| `POST heartbeat` | an allowed credential | device, `protocol`, `engine`, `at` | `{status, nextMs}` |
| `POST goodbye` | an allowed credential | | `{ok}` |

The device is `deviceId`, `name`, `platform`, `arch`, `agentVersion` and `engineVersion`. `deviceId` is random, is made the first time and does not change with the name of the computer. No folder, path nor project is sent with it.

For the page: `POST /api/runners/pairings/find` with that `request`, `GET /api/runners/pairings/:id` and `POST …/allow` and `…/deny`, only for administrators; `GET /api/runners?revoked=true` and `DELETE /api/runners/:id`.

## Presence

- A heartbeat each 20 seconds, and at once when the engine changes (`STARTING`, `READY`, `ERROR`). After 60 seconds without one, the computer is `OFFLINE`; `goodbye` does it at once.
- The status of the computer and the one of its engine are two different things.
- Presence is in the memory of the server. The database only keeps when it left, so it can go on sleeping.
- When Qualnexa does not answer, the Agent tries again after 2, 4, 8… up to 60 seconds, each one shortened at random up to half.
- One thread does everything, so there is never a second heartbeat.

## Work

The Agent gives the credential to its engine ([`IPC.md`](IPC.md)), which uses the same routes as the computers without an Agent: `projects`, `next` (waits up to 25 s), `folder`, `executions/:id/events` and `executions/:id/result`.

- A folder is asked for on the web and chosen in the window of the system. Its path stays on the computer; the names of the projects and of their tests are sent.
- An engine that dies (`ERROR` in the heartbeat) ends its run in `ERROR` at once. An Agent that is closed cancels it, and `goodbye` ends whatever was left. Nothing is resumed.
- What waits in the queue goes on waiting.

## Errors

| Code | Means | The Agent |
|---|---|---|
| `401 unknown_computer` | it was disconnected on the web | deletes its credential and offers Connect |
| `403 another_device` | the credential is of another `deviceId` | says it, and tries each minute |
| `426 unsupported_version` | the server does not understand this version | says it, and tries each minute |
| any other, also a `401` that is not of Qualnexa | the network, a proxy or a server that is starting | waits and tries again |

Only an answer of Qualnexa itself makes it forget the credential. Disconnecting deletes no folder nor project of the computer; when it is allowed again, it is the same one.

## Where the credential is

| System | Place |
|---|---|
| macOS | Keychain |
| Windows | Credential Manager |
| Linux | Secret Service (GNOME Keyring, KWallet) |

Its name is `com.qualnexa.agent` and its account is the address of the server. If the system has no safe place, it stays only in memory: the Agent works, says it, and has to be allowed again the next time. It is never written in a file.
