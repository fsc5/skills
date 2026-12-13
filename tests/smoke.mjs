import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"

const cwd = mkdtempSync(join(tmpdir(), "schrottplatz-"))
execFileSync("./install.sh", ["--local", cwd])
const server = spawn("opencode", ["serve", "--port", "0"], {
  cwd, timeout: 20000, env: { ...process.env, HOME: cwd, XDG_CONFIG_HOME: join(cwd, ".config") },
})
try {
  let startup = ""
  for await (const chunk of server.stdout) {
    startup += chunk
    if (startup.includes("server password ") && startup.endsWith("\n")) break
  }
  const url = startup.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
  const password = startup.match(/server password (\S+)/)?.[1]
  assert.ok(url && password, "Expected private OpenCode V2 server")
  async function api(path, body) {
    const r = await fetch(url + "/api/" + path, {
      headers: { Authorization: "Basic " + Buffer.from("opencode:" + password).toString("base64"),
        "Content-Type": "application/json" },
      method: body ? "POST" : "GET", body: JSON.stringify(body),
    })
    const text = await r.text()
    assert.ok(r.ok, `${path}: ${text.slice(0, 400)}`)
    return text && JSON.parse(text).data
  }
  const expected = ["feature", "oneshot", "quickfire", "usage", "setup-repo", "set-models", "verify", "maintain-verification"]
  let missing = expected
  for (let i = 0; i < 50 && missing.length; i++) {
    const commands = await api("command")
    missing = expected.filter(name => !commands.some(c => c.name === name))
    if (missing.length) await delay(100)
  }
  assert.deepEqual(missing, [])
  const agents = await api("agent")
  for (const id of ["bob", "peter", "justus", "skinny-norris"]) assert.ok(agents.some(a => a.id === id))
  const session = await api("session", { agent: "bob" })
  await api(`session/${session.id}/command`, { name: "usage", text: "session" })
  const forms = await api(`session/${session.id}/form`)
  assert.match(JSON.stringify(forms), /Cache read/)
  assert.deepEqual(await api(`session/${session.id}/message`), [])
  console.log("OpenCode loaded Schrottplatz and returned /usage session without a model call.")
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    const exit = once(server, "exit")
    server.kill()
    await exit
  }
  rmSync(cwd, { recursive: true, force: true })
}
