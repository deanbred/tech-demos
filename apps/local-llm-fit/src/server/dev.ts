/**
 * `bun run dev`: Bun API and the Vite dev server. Stops both when either exits.
 */
const appRoot = new URL("../..", import.meta.url).pathname

const api = Bun.spawn(["bun", "--watch", "run", "src/server/index.ts"], {
  cwd: appRoot,
  stdout: "inherit",
  stderr: "inherit",
})

const vite = Bun.spawn(["bunx", "--bun", "vite", "--host", "127.0.0.1"], {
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
