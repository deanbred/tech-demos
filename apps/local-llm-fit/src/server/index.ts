import { probeHardware } from "./hardware"
import { ollamaBench, ollamaChat, ollamaModels, ollamaStatus } from "./ollama"

const PORT = Number(process.env.PORT ?? 8794)

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status })
}

type ChatBody = {
  model?: unknown
  messages?: unknown
}

function isMessage(value: unknown): value is { role: string; content: string } {
  if (!value || typeof value !== "object") return false
  const message = value as { role?: unknown; content?: unknown }
  return typeof message.role === "string" && typeof message.content === "string"
}

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  async fetch(request) {
    const url = new URL(request.url)
    try {
      if (request.method === "GET" && url.pathname === "/api/hardware") {
        return json(await probeHardware())
      }
      if (request.method === "GET" && url.pathname === "/api/ollama/status") {
        return json(await ollamaStatus())
      }
      if (request.method === "GET" && url.pathname === "/api/ollama/models") {
        return ollamaModels()
      }
      if (request.method === "POST" && url.pathname === "/api/ollama/bench") {
        const body = (await request.json().catch(() => null)) as { model?: unknown } | null
        const model = typeof body?.model === "string" ? body.model.trim() : ""
        if (!model) return json({ error: "model is required" }, 400)
        return ollamaBench(model)
      }
      if (request.method === "POST" && url.pathname === "/api/ollama/chat") {
        const body = (await request.json().catch(() => null)) as ChatBody | null
        const model = typeof body?.model === "string" ? body.model.trim() : ""
        const messages = Array.isArray(body?.messages) ? body.messages.filter(isMessage) : []
        if (!model || messages.length === 0) return json({ error: "model and messages are required" }, 400)
        return ollamaChat(model, messages.slice(-12))
      }
      return json({ error: "not found" }, 404)
    } catch (error) {
      const message = error instanceof Error ? error.message : "request failed"
      return json({ error: message }, 500)
    }
  },
})

console.log(`local-llm-fit api http://127.0.0.1:${server.port}`)
