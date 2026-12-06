import type { EventPayload } from "../store/types.ts"

export const WEBHOOK_SOURCE = "mock-webhook"
export const WEBHOOK_ID = "mock-evt-deploy-1"
export const DIGEST_ID = "mock-evt-digest-1"
export const APPROVED_DEDUPE_KEY = "mock:outbox:approved-post"

export function digestDedupeKey(sourceEventId: string): string {
  return `mock:outbox:digest:${sourceEventId}`
}

export const WEBHOOK_PAYLOAD: EventPayload = {
  kind: "webhook",
  mock: true,
  text: "MOCK deploy hook: fixture build finished",
}

export const USER_MESSAGES = [
  "MOCK: the deploy note can wait",
  "MOCK: batch these with the hook",
  "MOCK: check back on a short timer",
] as const

export const DIGEST_PAYLOAD: EventPayload = {
  kind: "digest",
  mock: true,
  text: "MOCK digest after the approved notice",
}

export const FOLLOW_UP_LABEL = "MOCK follow-up: revisit the deploy note"
export const FOLLOW_UP_DELAY_MS = 1400
