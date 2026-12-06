import path from "node:path"
import { fileURLToPath } from "node:url"

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

const api = Bun.spawn(["bun", "--watch", "run", "src/server/index.ts"], {
  cwd: appRoot,
  stdout: "inherit",
  stderr: "inherit",
})

const vite = Bun.spawn(["bunx", "--bun", "vite"], {
  cwd: appRoot,
  stdout: "inherit",
  stderr: "inherit",
})

function shutdown() {
  api.kill()
  vite.kill()
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)

const code = await Promise.race([api.exited, vite.exited])
shutdown()
process.exit(code)
