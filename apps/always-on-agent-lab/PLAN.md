# always-on-agent-lab

## Goal

A local, single-user visual lab for Anthropic's published always-on agents pattern (https://claude.com/resources/articles/building-always-on-agents): watch an agent that is not actually always on — it sleeps, wakes for a short run, checkpoints memory, and sleeps again — built from the five primitives around the normal agent loop: event inbox, timers, memory, permissions, and outbox. The visual payoff is a live sleep/wake timeline plus the three queues, and a Kill worker control that shows crash, retry, and no duplicate sends.

## Verify first

Re-fetch the official guide at build time. If the published text differs from the notes below, follow the live article and note the difference in this app's README. This demo implements the published *custom-build* pattern in Bun; it is not Claude Managed Agents, not the Anthropic Agent SDK, and not a port of any Anthropic product. Do not vendor Anthropic source, and do not present Managed Agents, the Messages API, or the Agent SDK as required to run the lab.

Facts already checked on 2026-12-05 from the official article plus the two bookmarked write-ups. Reconfirm the article before locking copy in the README.

**Verified (official article, 2026-12-05)**
- Guide: https://claude.com/resources/articles/building-always-on-agents — “Building always-on agents.” Authored by William Hu, with thanks to Rodrigo Olivares and Michael Segner.
- Core claim, quote the idea not a star count: an always-on agent is a *user experience*, not a process that stays running. The agent spends most of its time asleep. A *run* receives an event, does the work, saves what happened, and goes back to sleep. A run happens inside a *session* (the transcript of messages and tool calls). The cycle repeats.
- Five core primitives around the ordinary agent loop: event inbox, timers, memory, permissions, and outbox.
- The article assumes a custom build (Messages API or Agent SDK are mentioned as options; Claude Managed Agents (beta) is a hosted alternative covered at the end). This lab is the custom-build path, implemented with Bun and `bun:sqlite`.
- Event inbox: every source (webhooks, scheduled tasks, background jobs, user replies) writes to one durable list (a database table) instead of calling the agent directly. A handler (HTTP endpoint) appends the row; a worker reads it. Direct-to-agent delivery has two failure modes the inbox exists to prevent: two events arriving at once can start competing runs, and a crash can lose an event.
- Inbox practices from the article, implement these:
  - Track status on each event. Deduplicate on unique identifiers from the source.
  - Start with one inbox (the article's “one inbox per user”; this single-user lab has one inbox and one worker).
  - The handler must acknowledge quickly. Webhook providers treat slow responses as failures. Lightweight checks only; deeper work, including any prompt-injection checks, happens during the run.
  - The inbox is the source of truth. When the worker wakes, it pulls the latest pending events from the inbox first, so a new worker can retry the same event after a crash.
  - One active worker per inbox at a time, so two runs cannot duplicate work or overwrite each other. Events that arrive mid-run are pushed to the *next* run (do not fold into the current run or interrupt it; that keeps the Kill-worker story simple).
  - Batch pending events into one run (for example, several user messages in a row get one reply).
  - Events that continue earlier work (a user reply, an approval) resume the existing session; everything else starts a new session.
- Timers: a separate durable table from the inbox. The inbox only holds work that is ready. Two categories: *follow-ups* (a deadline the agent sets for itself; mark done when fired) and *schedules* (a recurring cadence; advance the due time to the next occurrence). A timer never starts a run on its own. A scheduler polls at a fixed interval, fires due timers, writes an event into the inbox, and wakes the worker.
- Memory: its own store. Anthropic describes a directory of files mapped onto durable storage so memories outlive the worker. Store only what the agent cannot look up again (save a pointer if the source of truth lives elsewhere). Types to implement:
  - User instructions — own file, loaded at the start of every run.
  - User notes — start with one file; an index is enough to load at wakeup.
  - Past messages / already-reported — so the agent does not repeat itself (`reported.md` in the @undefinedKi write-up; the article calls this “past messages”).
  - Task progress — one progress file per ongoing task, plus an index.
  - A new session starts with this context overhead plus the triggering events. An existing session also brings back earlier messages and tool calls. If a session gets long, compact or start fresh, but anything that must persist has to already be in memory. Dreaming (a later pass over past sessions) is out of scope for the MVP.
- Permissions: a run holds the user's access and operates unattended. For each tool call, proceed, block, or wait for approval.
  - Credential proxy: the agent must not hold raw secrets. Outgoing calls go through a proxy outside the agent that injects credentials. In this lab the proxy is a stub (no real tokens).
  - Deferred tool calls: a risky or not-yet-allowed call ends the run, saves the session mid-call, shows the request in the UI, and the user's answer comes back as an inbox event that resumes the session. While that call is waiting, the worker may pick up other events.
- Outbox: always-on agents work in the background; the user gets the outcome, not a live token stream. A run ends in one of three ways: a message is sent to the outbox, the agent decides nothing needs to be sent, or a deferred tool call asks for approval. A formal outbox (its own table plus a dispatcher, analogous to inbox plus worker) exists so delivery can be paced and so the agent can recover from errors. Delivery must be idempotent: each outgoing message has a dedupe key, and a retried run must not send the same message twice. The article's product advice is to start quiet and earn attention over time; the mock agent should prefer one summary over a burst of notices.
- Cycle: every run starts from an inbox event (user message, webhook, or timer). The worker starts a run in a new or existing session, the agent reads memory, acts within permissions, updates memory, and may enqueue an outbox row. A run can set a timer that later wakes it; a user reply or approval returns as an inbox event.

**Verified (bookmarked write-ups, used only as commentary on the same guide)**
- @undefinedKi, 2026-11-21 12:58 PM ET (https://x.com/undefinedKi/status/2124200881314808015): the five pieces, inbox as one table with a single worker, timers in a separate table, memory files (`instructions.md`, `index.md`, `reported.md` on every run; notes and per-task progress on demand), credentials in an outside proxy, deferred tool calls, and the three ways a run ends. Do not treat engagement counts as facts to display.
- @TekonBurns, 2026-11-13 2:45 PM ET (https://x.com/TekonBurns/status/2121328737174388847): same five pieces; stresses fast webhook ack, one active worker so runs never collide, batching rapid messages, follow-ups vs recurring schedules, lean memory plus later dreaming, no raw keys in the sandbox, deferred tool calls that do not block the worker, and an outbox that paces notifications. Links the official guide. Do not treat like/bookmark/view counts as facts to display.

**Unconfirmed — do not invent**
- The official article's exact first-publish timestamp (it was already circulating on X by 2026-11-13). Cite the article URL, not a guessed date, in the UI.
- Any official Anthropic reference implementation, package name, or CLI for this pattern. There isn't one in the article; this lab is an original demo of the published design.
- Claude Managed Agents APIs, hosted memory, dreaming, scheduled deployments, or vault behavior. Do not build against them and do not imply the lab uses them.
- Live-model output shape. In live mode, show the model reply and the tool calls it actually emits; if a call is missing or malformed, do not invent a send, a timer, or a memory write.

## Single-user MVP

**In:**
- A one-page Bun web app, one inbox, one worker, one mock user. The screen has:
  1. **Sleep/wake timeline** — the visual payoff. Each run is a labeled beat: sleep, wake, batch contents, tools, memory writes, outbox decision (send / send nothing / deferred), crash, retry, sleep. Status chips for worker state (asleep / running / crashed / restarting).
  2. **Queue panes** for the inbox (pending / in-flight / done, with source and source-id), the timer table (follow-up vs schedule, due time, fired/done), and the outbox (dedupe key, pending / delivered / suppressed, delivery count).
  3. **Memory pane** — the durable files (`instructions.md`, `notes.md`, `reported.md`, `index.md`, and any `progress/*.md`) as they look after the last checkpoint, with a MOCK label in mock mode.
  4. **Permissions pane** — the tool allowlist, a stub credential-proxy indicator (present/absent, never a secret), and any deferred call waiting for approval, with Approve / Deny.
- Controls, always available: Play scripted session, Inject webhook, Inject user message, Arm follow-up timer, Kill worker, Reset lab, Mock/Live toggle. Play scripted session is what the screenshot and video should use.
- Scripted session (checked-in, deterministic, fully usable with no API key and no network). It must, in order, make all of the following visible, and every fixture, queue row, timeline beat, memory file, and chip must be labeled **MOCK**:
  1. A webhook POST is acknowledged immediately after a durable inbox write, *before* the worker run starts. The ack and the later wake are separate beats on the timeline.
  2. A second webhook with the same source + source-id is accepted and deduplicated (no second inbox row, no second run).
  3. A short burst of user messages is batched into a single run.
  4. The worker wakes, the mock agent reads instructions + reported + index, writes a progress file and an update to `reported.md`, and goes back to sleep.
  5. The agent sets a follow-up timer; the scheduler fires it into the inbox; the worker wakes again.
  6. A risky tool (for example “post publicly” or “send external mail”) is not on the allowlist, so the run ends on a deferred tool call; Approve resumes the session via a new inbox event.
  7. An outbox row is written with a stable dedupe key and the dispatcher delivers it once.
  8. **Kill worker:** during a later run, *after* the outbox row has been inserted but *before* the inbox event is marked done, Kill worker crashes the in-process worker. The timeline shows the crash. A new worker picks up the same inbox event (inbox is source of truth; the in-flight lease expires or is released). The retried run hits the same outbox dedupe key, so delivery count stays 1 — no duplicate send. The event is then marked done and the worker sleeps.
- Webhook handler: `POST` an HTTP endpoint that writes the inbox row (or no-ops on a duplicate source-id) and returns immediately (200 or 202). Do not run the agent inside the request. The scripted “Inject webhook” and the Play script both go through this handler, not around it.
- Worker: exactly one active worker for the inbox, with a sqlite lease/heartbeat so a kill or crash lets a successor claim in-flight events. On wake, load pending events, batch them, run the agent, checkpoint memory, enqueue outbox rows, then sleep. Use WAL mode on the sqlite file.
- Outbox dispatcher: reads pending rows, delivers through a mock transport in mock mode (an in-memory “delivered messages” log, labeled MOCK), and records the attempt against the dedupe key so retries are no-ops.
- Modes:
  - **Mock (default):** no API key, no network. The scripted agent is a deterministic policy over event types and the allowlist. Mock mode must never call `fetch`, an LLM, or any other network endpoint.
  - **Live:** only when an LLM key is configured. A thin Bun server holds the key and calls an OpenAI-compatible Chat Completions API; the browser never receives the key. The model may choose tools only from the same allowlist; the inbox, timers, memory, permissions, and outbox still mediate every side effect. Ship `.env.example` with `LLM_API_KEY=`, `LLM_MODEL=`, and optional `LLM_BASE_URL=` (if unset, document `https://api.openai.com/v1` as the default). Do not bake in a trendy model name as “the official model”; Anthropic did not specify one for a custom build. Label live output **LIVE**. If the user switches to Live without a key or model, show clear setup help and do not crash.
- Status chips: Mock/Live, worker state, key present/absent (never the key itself).
- README: what the pattern is (official guide URL + both bookmark links), William Hu attribution, that this is a custom-build demo and not Claude Managed Agents, how to run (`bun install && bun run dev` from this folder), mock vs live, env vars, sqlite file location (gitignored), the scripted-session steps, and anything that could not be reconfirmed from the live article. Never present invented numbers, GitHub stats, or X engagement counts as live facts. Label mock data as mock.

**Out:** multi-user or accounts, multiple inboxes or competing workers, Claude Managed Agents / Agent SDK / Messages API as a runtime dependency, dreaming, real third-party webhooks (GitHub, Slack, email), a real credential vault or real secrets, auto-mode classifiers, message-volume evals, session compaction beyond a hard cap that starts a new session, committing keys or the sqlite database, calling any network endpoint in mock mode, presenting invented metrics as live facts, anything outside this folder except the tracking update.

## Tasks (vertical slices)

1. Scaffold with `bunx create-vite` (react-ts, skip install), write `bunfig.toml` with `[install] minimumReleaseAge = 259200`, then `bun install`. Initialize shadcn/ui with a minimalist preset and add components on demand. Gitignore the sqlite file, `.env`, and any local data dir.
2. Durable store in `bun:sqlite` (WAL): inbox (status, source, source_event_id unique, payload, session pointer), timers (category, due_at, recurrence, status), memory files (path, content, updated_at), outbox (dedupe_key unique, status, delivery_count, body), runs/timeline events, and a single worker lease. HTTP handler that acks after a durable write. Unit-test source-id dedupe and “ack returns before the run starts.”
3. Worker + mock agent + scheduler + outbox dispatcher: one worker, batching, memory checkpoints, follow-up and schedule firing into the inbox, allowlist + deferred tool calls, idempotent outbox. Unit-test crash recovery (kill after outbox insert, before inbox done → successor retries, delivery_count stays 1) and outbox dedupe (two enqueue attempts with the same key produce one delivery).
4. UI: timeline, three queues, memory and permissions panes, Play scripted session, Kill worker, Inject controls, Approve/Deny, Reset lab, Mock/Live toggle, MOCK labels, status chips. Live-update the timeline (SSE from the Bun server, or short polling if SSE is messy). The app must be fully usable in mock mode here.
5. Thin Bun server + live runner (OpenAI-compatible Chat Completions, key only on the server, same allowlist and side-effect tables). Wire the toggle and the missing-key help. Live mode must still go through inbox, permissions, memory, and outbox — the model does not send or write directly.
6. Validation: `bun test` is green (dedupe, crash recovery, idempotent outbox). Capture at least one screenshot AND one video of a mock-mode Play scripted session that shows: fast webhook ack, source-id dedupe, batched messages, a sleep/wake cycle with a memory checkpoint, a timer firing into the inbox, a deferred approval, an outbox delivery, then Kill worker → retry → still one delivery, all labeled MOCK. Embed both artifacts in the PR body and say they are mock mode.

## Stack

- Bun — repo standard; runtime, package manager, `bun:sqlite`, `bun test`, and the thin HTTP/SSE server
- Vite + React + shadcn/ui — one-screen utility; official scaffold, matches sibling demos
- `bun:sqlite` — the durable inbox, timers, memory files, outbox, and worker lease; no extra database dependency
- OpenAI-compatible Chat Completions — live mode only; one boring, well-documented API, key stays on the server

## Layout

```
apps/always-on-agent-lab/
  PLAN.md
  bunfig.toml
  README.md
  .env.example
  src/
    inbox/         # table, HTTP handler, source-id dedupe, ack-before-run
    timers/        # follow-ups + schedules, scheduler that writes to the inbox
    memory/        # durable files, checkpoints, load-on-wake
    permissions/   # allowlist, stub credential proxy, deferred calls
    outbox/        # table, dispatcher, dedupe key, mock transport
    worker/        # single lease, batch, run, sleep, crash/retry
    agent/         # mock policy (default) + optional live runner
    fixtures/      # scripted session, labeled MOCK
    server/        # Bun HTTP + SSE, never returns the key
    ui/            # timeline, queues, memory, permissions, controls
```

## Testing and hooks

- Focused `bun test` coverage, no API key required:
  1. Inbox source-id dedupe: the same `(source, source_event_id)` does not insert a second row or start a second run; a distinct id does.
  2. Fast ack: the webhook handler returns only after the row is durable and before the worker run begins.
  3. Crash recovery: crash the worker after an outbox insert and before the inbox event is marked done; a new worker retries the same event and finishes it.
  4. Idempotent outbox: the retried run uses the same dedupe key, so `delivery_count` remains 1 and the mock transport records one send.
- No git hooks.

## Deferred

- Dreaming / sleep-time curation of memory, and evals for how talkative the outbox should be.
- Claude Managed Agents, the Agent SDK, or the Messages API as a runtime.
- Real webhook providers, a real secret vault, auto-mode classifiers, and multi-user / sharded inboxes.
- A live screenshot if the build VM has no LLM key (mock artifacts are enough).
