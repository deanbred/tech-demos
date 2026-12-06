import path from "node:path"
import { fileURLToPath } from "node:url"
import { createLab } from "../lab.ts"

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const dbPath = path.join(appRoot, "data", "lab.sqlite")

const lab = createLab({
  dbPath,
  autoRecover: true,
  recoverDelayMs: 1400,
})
lab.scheduler.start(400)

const port = Number(process.env.PORT ?? 8791)

Bun.serve({
  port,
  hostname: "127.0.0.1",
  fetch(req, server) {
    return lab.fetch(req, server)
  },
})

console.log(`always-on agent lab API on http://127.0.0.1:${port}`)
console.log(`sqlite ${dbPath}`)
