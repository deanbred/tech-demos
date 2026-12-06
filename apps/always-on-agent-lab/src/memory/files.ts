import type { LabStore } from "../store/db.ts"

export const INSTRUCTIONS_PATH = "instructions.md"
export const NOTES_PATH = "notes.md"
export const REPORTED_PATH = "reported.md"
export const INDEX_PATH = "index.md"
export const PROGRESS_PATH = "progress/mock-deploy-note.md"

const SESSION_HARD_CAP = 40

export function seedMemory(store: LabStore, now: number, mode: "mock" | "live"): void {
  const tag = mode === "mock" ? "MOCK" : "LIVE"
  store.writeMemory(
    INSTRUCTIONS_PATH,
    `${tag}

You are the single-user lab agent for the published always-on pattern.
Stay quiet: one summary is better than a burst of notices.
Never hold raw credentials. Public posts and external mail wait for approval.
Save only what you cannot look up again. If the source of truth lives elsewhere, keep a pointer.
`,
    now,
  )
  store.writeMemory(NOTES_PATH, `${tag}\n\nNo notes yet.\n`, now)
  store.writeMemory(REPORTED_PATH, `${tag}\n\nNothing reported yet.\n`, now)
  store.writeMemory(
    INDEX_PATH,
    `${tag}\n\n- ${NOTES_PATH}\n- ${REPORTED_PATH}\n- ${INSTRUCTIONS_PATH}\n`,
    now,
  )
}

export function loadWakeContext(store: LabStore): { instructions: string; reported: string; index: string } {
  return {
    instructions: store.readMemory(INSTRUCTIONS_PATH) ?? "",
    reported: store.readMemory(REPORTED_PATH) ?? "",
    index: store.readMemory(INDEX_PATH) ?? "",
  }
}

export function transcriptTooLong(transcript: unknown[]): boolean {
  return transcript.length >= SESSION_HARD_CAP
}

export { SESSION_HARD_CAP }
