/** Scripted stand-in used only when Ollama is not reachable. Not a measurement. */
export const MOCK_TOKENS_PER_SEC = 12.4

export const SPEED_PROMPT = "Explain in 3 sentences how a car engine works"

export const MOCK_BENCH_TEXT =
  "MOCK: A car engine mixes fuel with air, compresses it, and a spark pushes the piston. This paragraph is scripted example text. It is not an Ollama response, and the token rate next to it is not a measurement."

export const MOCK_CHAT_TEXT =
  "No model is connected. This MOCK reply is a scripted example, not an answer from a local model."

export async function streamText(
  text: string,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const parts = text.split(/(\s+)/)
  for (const part of parts) {
    if (signal?.aborted) return
    onChunk(part)
    await new Promise((resolve) => setTimeout(resolve, 28))
  }
}
