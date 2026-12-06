export type ToolDisposition = "allow" | "defer"

export type ToolSpec = {
  name: string
  disposition: ToolDisposition
  description: string
}

/** Tools the lab will run. Deferred tools end the run and wait for an inbox approval. */
export const TOOLS: ToolSpec[] = [
  {
    name: "read_memory",
    disposition: "allow",
    description: "Read one durable memory file by path.",
  },
  {
    name: "write_memory",
    disposition: "allow",
    description: "Checkpoint one durable memory file. Write only what cannot be looked up again.",
  },
  {
    name: "set_timer",
    disposition: "allow",
    description: "Arm a follow-up or a recurring schedule. The timer fires into the inbox later.",
  },
  {
    name: "enqueue_outbox",
    disposition: "allow",
    description: "Enqueue one user-visible message. Delivery is idempotent on dedupe_key.",
  },
  {
    name: "post_publicly",
    disposition: "defer",
    description: "Publish outside the lab. Not allowed unattended; the run waits for approval.",
  },
  {
    name: "send_external_mail",
    disposition: "defer",
    description: "Send mail outside the lab. Not allowed unattended; the run waits for approval.",
  },
]

export function dispositionFor(name: string): ToolDisposition | "block" {
  const tool = TOOLS.find((item) => item.name === name)
  if (!tool) return "block"
  return tool.disposition
}

export function credentialProxy(mode: "mock" | "live"): {
  present: true
  secret: null
  note: string
} {
  const tag = mode === "mock" ? "MOCK" : "LIVE"
  return {
    present: true,
    secret: null,
    note: `${tag} stub proxy is present and holds no secret. Outgoing calls would be stamped here, outside the agent.`,
  }
}
