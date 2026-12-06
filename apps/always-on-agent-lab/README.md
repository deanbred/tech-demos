# Always-on agent lab

A local, single-user lab for the pattern in [Building always-on agents](https://claude.com/resources/articles/building-always-on-agents) by William Hu (thanks in the article to Rodrigo Olivares and Michael Segner).

An always-on agent is a user experience, not a process that stays running. It spends most of its time asleep. A **run** receives an event, does the work, saves what happened, and goes back to sleep inside a **session**. This screen shows that cycle: a sleep/wake timeline, the inbox, timers, memory files, permissions, and the outbox.

This is a **custom-build demo** of that published pattern, written for Bun. It is not Claude Managed Agents, not the Anthropic Agent SDK, and not the Messages API. Nothing here is an official Anthropic product. The two bookmark threads that point at the same guide are commentary only:

- https://x.com/undefinedKi/status/2124200881314808015
- https://x.com/TekonBurns/status/2121328737174388847

No engagement counts are shown. The article URL is the citation. The page does not state a first-publish timestamp.

## Run

From this folder:

```bash
bun install && bun run dev
```

Open the Vite URL it prints (port 5191). The API listens on `127.0.0.1:8791`. Mock mode is the default: no API key and no network calls from the agent.

`bun test` covers inbox source-id dedupe, the webhook ack returning before a run starts, crash recovery, and idempotent outbox delivery.

## Mock and live

**Mock** plays a checked-in script. Every fixture, queue row, timeline beat, memory file, and chip is labeled MOCK. The script, in order:

1. A webhook is acknowledged after a durable inbox write, before the worker wakes.
2. The same source and source-id is accepted and dropped. No second row, no second run.
3. Three user messages are batched into that same run.
4. The worker reads `instructions.md`, `reported.md`, and `index.md`, writes `progress/mock-deploy-note.md` and an update to `reported.md`, and sleeps.
5. The follow-up timer fires into the inbox and the worker wakes again.
6. `post_publicly` is not on the auto allowlist, so the run ends on a deferred tool call. Approve resumes that session through a new inbox event.
7. One outbox row is delivered once, under a stable dedupe key.
8. A later run inserts an outbox row and Kill worker crashes it before the inbox event is marked done. A new worker retries the same event. The dedupe key keeps the delivery count at 1.

**Live** is optional. Set these in `.env` (see `.env.example`) and restart `bun run dev`:

| Variable | Role |
| --- | --- |
| `LLM_API_KEY` | Server only. Never sent to the browser. |
| `LLM_MODEL` | Whichever chat model you want. The article does not name one for a custom build. |
| `LLM_BASE_URL` | Optional. Defaults to `https://api.openai.com/v1`. |

The server calls an OpenAI-compatible Chat Completions endpoint. The model may use only the same tool list the mock agent uses. Inbox, timers, memory, permissions, and the outbox still mediate every side effect. If Live is selected without a key or a model, the page explains the setup and does not crash. Live output is labeled LIVE. A missing or malformed tool call does not invent a send, a timer, or a memory write.

Switching to Live without those variables shows the help text. Mock mode never calls `fetch`.

## Files

SQLite lives at `data/lab.sqlite` (WAL). That directory, `.env`, and the database are gitignored.

The credential proxy on the permissions pane is a stub: it is present and it holds no secret.

## Reconfirmed against the live article (2026-12-06)

The page at the URL above still matches the five primitives, the sleep/wake cycle, inbox dedupe and fast ack, one active worker, batching, separate follow-up and schedule timers, memory files loaded at wake, deferred tool calls, and the three ways a run can end.

Choices this lab makes, where the article allows more than one:

- When an event arrives mid-run, the article allows pushing it to the next run, folding it into the current run, or interrupting. This lab always pushes it to the next run.
- The article says many agents can send directly, and a formal outbox is for pacing and for recovering from errors. This lab uses the formal outbox so a killed worker cannot deliver twice.
- The Managed Agents section says a scheduled deployment can start a session without the inbox. This lab is the custom-build path, so every timer is written into the inbox first.
- Past messages are a `reported.md` file loaded on every run (the article's separate-file option).
- Auto-mode classifiers and dreaming are described in the article and left out of this demo.

Could not be reconfirmed because the article does not state them: a first-publish timestamp, and any official reference implementation, package name, or CLI for the pattern. The lab does not display the article's background cost comparison, or any other figure, as a measurement of this demo.
