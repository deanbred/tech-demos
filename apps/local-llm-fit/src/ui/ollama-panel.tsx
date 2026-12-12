import { useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MOCK_BENCH_TEXT, MOCK_CHAT_TEXT, MOCK_TOKENS_PER_SEC, SPEED_PROMPT, streamText } from "../ollama/mock"

type LiveModel = { name: string }

type ChatLine = { role: "user" | "assistant"; text: string; mock: boolean }

export function OllamaPanel() {
  const [reachable, setReachable] = useState<boolean | null>(null)
  const [models, setModels] = useState<LiveModel[]>([])
  const [model, setModel] = useState("")
  const [benchText, setBenchText] = useState("")
  const [benchRate, setBenchRate] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [draft, setDraft] = useState("")
  const [lines, setLines] = useState<ChatLine[]>([])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const response = await fetch("/api/ollama/status")
        const body = (await response.json()) as { reachable?: boolean }
        if (cancelled) return
        const ok = body.reachable === true
        setReachable(ok)
        if (!ok) return
        const tags = await fetch("/api/ollama/models")
        const listed = (await tags.json()) as { models?: Array<{ name?: string }> }
        if (cancelled) return
        const names = (listed.models ?? []).flatMap((item) => (item.name ? [{ name: item.name }] : []))
        setModels(names)
        setModel(names[0]?.name ?? "")
      } catch {
        if (!cancelled) setReachable(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const mock = reachable !== true

  async function runBench() {
    setRunning(true)
    setBenchText("")
    setBenchRate(null)
    try {
      if (mock) {
        await streamText(MOCK_BENCH_TEXT, (chunk) => setBenchText((current) => current + chunk))
        setBenchRate(`${MOCK_TOKENS_PER_SEC} tok/s · MOCK example, not a measurement`)
        return
      }
      const response = await fetch("/api/ollama/bench", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      })
      const body = (await response.json()) as { tokensPerSecond?: number; error?: string | null }
      setBenchText(body.error ? `LIVE error: ${body.error}` : "LIVE benchmark finished.")
      if (body.tokensPerSecond != null) setBenchRate(`${body.tokensPerSecond} tok/s · LIVE`)
    } finally {
      setRunning(false)
    }
  }

  async function sendChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || running) return
    setDraft("")
    setLines((current) => [...current, { role: "user", text, mock }])
    setRunning(true)
    const index = lines.length + 1
    setLines((current) => [...current, { role: "assistant", text: "", mock }])
    try {
      if (mock) {
        await streamText(MOCK_CHAT_TEXT, (chunk) => {
          setLines((current) => current.map((line, lineIndex) => (lineIndex === index ? { ...line, text: line.text + chunk } : line)))
        })
        return
      }
      const response = await fetch("/api/ollama/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages: [{ role: "user", content: text }] }),
      })
      if (!response.body) return
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      while (true) {
        const step = await reader.read()
        if (step.done) break
        buffer += decoder.decode(step.value, { stream: true })
        const parts = buffer.split("\n")
        buffer = parts.pop() ?? ""
        for (const part of parts) {
          if (!part.trim()) continue
          const parsed = JSON.parse(part) as { message?: { content?: string }; error?: string }
          const chunk = parsed.message?.content ?? parsed.error ?? ""
          if (!chunk) continue
          setLines((current) => current.map((line, lineIndex) => (lineIndex === index ? { ...line, text: line.text + chunk } : line)))
        }
      }
    } finally {
      setRunning(false)
    }
  }

  return (
    <Card data-testid="ollama-panel">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Ollama
          <span
            data-testid="ollama-mode"
            className={`rounded-md px-2 py-0.5 text-xs font-medium ${mock ? "verdict-tight" : "verdict-fits"}`}
          >
            {reachable == null ? "checking" : mock ? "MOCK" : "LIVE"}
          </span>
        </CardTitle>
        <CardDescription>
          {mock
            ? "Ollama is not reachable at http://127.0.0.1:11434. Benchmark and chat below are MOCK streams, not a model."
            : "LIVE: this server is proxying http://127.0.0.1:11434. The browser does not talk to Ollama directly."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {!mock && models.length > 0 ? (
          <div className="grid gap-1">
            <Label htmlFor="ollama-model">Installed model</Label>
            <select
              id="ollama-model"
              className="h-8 max-w-md rounded-lg border border-input bg-background px-2 text-sm"
              value={model}
              onChange={(event) => setModel(event.target.value)}
            >
              {models.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="grid gap-2">
          <p className="text-sm">
            Speed prompt (same text uai uses): <span className="text-muted-foreground">{SPEED_PROMPT}</span>
          </p>
          <Button type="button" onClick={() => void runBench()} disabled={running || (!mock && !model)} data-testid="run-benchmark">
            {mock ? "Run MOCK benchmark" : "Run LIVE benchmark"}
          </Button>
          {benchText ? (
            <p className="rounded-md border p-3 text-sm" data-testid="bench-output">
              {benchText}
            </p>
          ) : null}
          {benchRate ? (
            <p className="text-sm font-medium" data-testid="bench-rate">
              {benchRate}
            </p>
          ) : null}
        </div>
        <form className="grid gap-2" onSubmit={(event) => void sendChat(event)} aria-labelledby="chat-heading">
          <h3 id="chat-heading" className="text-sm font-medium">
            {mock ? "MOCK chat" : "LIVE chat"}
          </h3>
          <div className="grid gap-2 rounded-md border p-3" data-testid="chat-log" aria-live="polite">
            {lines.length === 0 ? <p className="text-sm text-muted-foreground">No messages yet.</p> : null}
            {lines.map((line, index) => (
              <p key={`${line.role}-${index}`} className="text-sm">
                <span className="font-medium">{line.role === "user" ? "You" : line.mock ? "MOCK" : "LIVE"}: </span>
                {line.text}
              </p>
            ))}
          </div>
          <Label htmlFor="chat-input">Message</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="chat-input"
              name="message"
              value={draft}
              data-testid="chat-input"
              autoComplete="off"
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button type="submit" disabled={running || draft.trim() === ""}>
              Send
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
