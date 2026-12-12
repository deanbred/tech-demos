const OLLAMA = "http://127.0.0.1:11434"

const SPEED_PROMPT = "Explain in 3 sentences how a car engine works"
const SPEED_MAX_TOKENS = 256

export async function ollamaStatus(): Promise<{ reachable: boolean }> {
  try {
    const response = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(800) })
    return { reachable: response.ok }
  } catch {
    return { reachable: false }
  }
}

export async function ollamaModels(): Promise<Response> {
  try {
    const response = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2000) })
    const text = await response.text()
    return new Response(text, {
      status: response.status,
      headers: { "Content-Type": "application/json" },
    })
  } catch {
    return Response.json({ models: [], error: "Ollama is not reachable at http://127.0.0.1:11434" }, { status: 503 })
  }
}

type GenerateBody = {
  eval_count?: number
  eval_duration?: number
  error?: string
}

/** uai/ollama.py speed_test: tok/s = eval_count / (eval_duration / 1e9). */
export async function ollamaBench(model: string): Promise<Response> {
  try {
    const response = await fetch(`${OLLAMA}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        prompt: SPEED_PROMPT,
        stream: false,
        think: false,
        options: { num_predict: SPEED_MAX_TOKENS },
      }),
      signal: AbortSignal.timeout(120_000),
    })
    const body = (await response.json()) as GenerateBody
    const count = Number(body.eval_count ?? 0)
    const duration = Number(body.eval_duration ?? 0)
    const tokensPerSecond = count > 0 && duration > 0 ? Math.round((count / (duration / 1e9)) * 10) / 10 : 0
    return Response.json({
      live: true,
      model,
      prompt: SPEED_PROMPT,
      tokensPerSecond,
      evalCount: count,
      evalDurationNs: duration,
      error: body.error ?? null,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ollama benchmark failed"
    return Response.json({ live: false, error: message }, { status: 503 })
  }
}

type ChatMessage = { role: string; content: string }

export async function ollamaChat(model: string, messages: ChatMessage[]): Promise<Response> {
  try {
    const upstream = await fetch(`${OLLAMA}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: AbortSignal.timeout(120_000),
    })
    if (!upstream.ok || !upstream.body) {
      const text = await upstream.text()
      return Response.json({ error: text || "Ollama chat failed" }, { status: upstream.status || 502 })
    }
    return new Response(upstream.body, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ollama chat failed"
    return Response.json({ error: message }, { status: 503 })
  }
}
