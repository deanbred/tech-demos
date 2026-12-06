export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}

export function modeTag(mode: "mock" | "live"): "MOCK" | "LIVE" {
  return mode === "mock" ? "MOCK" : "LIVE"
}
