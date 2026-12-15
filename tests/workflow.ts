import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import plugin, { report, resolve } from "../plugin/index.ts"

function repository(directory: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim()
  git("init", "-q", "-b", "main")
  git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-qm", "base")
  return git
}

test("each flag selects exactly one column across all roles", () => {
  const profiles = ["eco", "balanced", "quality", "max"]
  const roles = ["bob", "skinny-norris", "peter", "justus"]
  const models = Object.fromEntries(roles.map(role => [
    role, Object.fromEntries(profiles.map(profile => [profile, `${role}/${profile}`])),
  ]))
  for (const profile of profiles) {
    const result = resolve(`--${profile} task`, {}, { models }, false)
    for (const role of roles) assert.equal(result.models[role], `${role}/${profile}`)
  }
})

test("overrides are per profile; oneshots skip Skinny and validate flags", () => {
  const global = { models: { bob: { balanced: "a/b" }, peter: { balanced: "a/c" },
    "skinny-norris": { balanced: "a/d" }, justus: { balanced: "a/e" } } }
  const project = { models: { peter: { balanced: "a/f#high" }, justus: { balanced: "inherit" } } }
  assert.deepEqual(resolve("--verbose fix --eco", global, project, true), {
    profile: "balanced", verbose: true, models: { bob: "a/b", peter: "a/f#high" },
  })
  assert.equal(resolve("fix", global, project, false).models["skinny-norris"], "a/d")
  assert.throws(() => resolve("--eco --max", {}, {}, false))
  assert.throws(() => resolve("--invalid", {}, {}, false))
})

test("workflow deltas exclude old work and aggregate repeated agent sessions", () => {
  const row = { agent: "peter", input: 20, output: 4, reasoning: 1, read: 8, write: 0, cost: 0.1 }
  const before = { old: row, first: row }
  const after = { ...before, first: { ...row, input: 23 }, second: row, root: { ...row, agent: "bob" } }
  const text = report(after, before)
  assert.match(text, /peter \| 23 \| 4 \| 1 \| 8 \| 0 \| 0.10000/)
  assert.match(text, /Total \| 43 \| 8 \| 2 \| 16 \| 0 \| 0.20000/)
  assert.throws(() => report(before, after), /reset/)
})

test("a new delegation honors the selected model, a correction keeps the child session", async () => {
  let hook
  await plugin.setup({
    tool: { transform() {}, hook(_, fn) { hook = fn } }, command: { transform() {} },
    storage: { get: async () => ({ models: { peter: "a/b" } }) },
  })
  const request = { agent: "bob", tool: "subagent", input: { agent: "peter" } }
  await hook(request)
  assert.equal(request.input.model, "a/b")
  const followup = { ...request, input: { agent: "peter", sessionID: "existing" } }
  await hook(followup)
  assert.equal(followup.input.model, undefined)
})

test("workflow selects and restores Bob, freezes usage, then starts a fresh baseline", async t => {
  const directory = await mkdtemp(join(tmpdir(), "schrottplatz-test-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  repository(directory)
  const oldConfig = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = directory
  t.after(() => {
    if (oldConfig) process.env.XDG_CONFIG_HOME = oldConfig
    else delete process.env.XDG_CONFIG_HOME
  })
  await mkdir(join(directory, ".opencode"))
  await writeFile(join(directory, ".opencode/schrottplatz.json"), JSON.stringify({
    models: { bob: { economy: "example/org/model#high", maximum: "old/model", max: "example/org/model#high" },
      peter: { eco: "example/org/model" }, "skinny-norris": { eco: "unavailable/model" } },
  }))
  const root = { id: "session", location: { directory }, agent: "bob", model: { providerID: "original", id: "default" }, cost: 0,
    tokens: { input: 140, output: 5, reasoning: 1, cache: { read: 0, write: 0 } } }
  const commands = {}, storage = new Map()
  let usage, review, prompt
  await plugin.setup({
    location: { directory }, storage,
    model: { list: () => ({ data: [{ providerID: "example", id: "org/model", variants: [{ id: "high" }] }] }) },
    session: {
      get: () => root, list: () => ({ data: [], cursor: {} }),
      move: ({ directory }) => { root.location = { directory } },
      switchAgent: ({ agent }) => { root.agent = agent }, switchModel: ({ model }) => { root.model = model },
      prompt: p => { prompt = p },
    },
    tool: { transform: fn => fn({ add: tool => {
      if (tool.name === "schrottplatz_usage") usage = tool.execute
      if (tool.name === "quickfire_review") review = tool.execute
    } }), hook() {} },
    command: { transform: fn => fn({ add: c => { commands[c.name] = c.execute } }) },
  })
  const context = { sessionID: root.id }
  await commands.feature({ ...context, prompt: { text: "--max change it" } })
  assert.equal(root.model.variant, "high")
  assert.equal(root.model.id, "org/model")
  assert.match(prompt.text, /feature · max · lean/)
  root.tokens.input += 20
  await usage({ finish: true }, context)
  assert.equal(root.model.providerID, "original")
  root.tokens.input += 4
  assert.match((await usage({}, context)).content, /Total \| 20 /)
  await commands.oneshot({ ...context, prompt: { text: "--eco fix it" } })
  assert.match(prompt.text, /eco · bob: example\/org\/model#high · peter: example\/org\/model · justus: inherit/)
  assert.equal(root.model.variant, "high")
  root.tokens.input += 10
  assert.match((await usage({}, context)).content, /Total \| 10 /)
  await commands.quickfire({ ...context, prompt: { text: "--eco fix spacing" } })
  assert.match(prompt.text, /^--eco fix spacing\n\nSchrottplatz \/quickfire · eco · lean/)
  assert.equal(root.agent, "peter")
  assert.equal(root.model.variant, undefined)
  assert.doesNotMatch(prompt.text, /skinny-norris/)
  root.tokens.input += 17
  await review({}, context)
  assert.equal(root.agent, "bob")
  assert.equal(root.model.variant, "high")
  await assert.rejects(review({}, context), /No active Quickfire/)
  root.tokens.input += 3
  const result = await usage({ finish: true }, context)
  assert.match(result.content, /peter \| 17 /)
  assert.match(result.content, /bob \| 3 /)
  assert.equal(root.model.providerID, "original")
})

test("parallel commands edit independent worktrees without disturbing a dirty checkout", async t => {
  const directory = await mkdtemp(join(tmpdir(), "schrottplatz parallel "))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const git = repository(directory)
  const base = git("rev-parse", "HEAD")
  git("update-ref", "refs/remotes/origin/main", base)
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
  git("switch", "-qc", "unrelated")
  git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "--allow-empty", "-qm", "local")
  await writeFile(join(directory, "local.txt"), "keep")
  git("add", "local.txt")
  const status = git("status", "--porcelain=v2", "--branch")
  const commands = {}, sessions = new Map(), storage = new Map()
  await plugin.setup({
    location: { directory }, storage,
    model: { list: () => ({ data: [] }) },
    session: {
      get: ({ sessionID }) => sessions.get(sessionID),
      list: () => ({ data: [], cursor: {} }),
      move: ({ sessionID, directory }) => { sessions.get(sessionID).location = { directory } },
      switchAgent() {},
      prompt: async ({ sessionID }) => {
        const path = sessions.get(sessionID).location.directory
        assert.notEqual(path, directory)
        assert.equal(git("-C", path, "rev-parse", "HEAD"), base)
        await writeFile(join(path, "same.txt"), sessionID, { flag: "wx" })
      },
    },
    tool: { transform() {}, hook() {} },
    command: { transform: fn => fn({ add: c => { commands[c.name] = c.execute } }) },
  })
  await Promise.all(["feature", "oneshot", "quickfire", "quickfire"].map(async (name, i) => {
    const sessionID = String(i)
    sessions.set(sessionID, { id: sessionID, location: { directory }, tokens: { cache: {} } })
    await commands[name]({ sessionID, prompt: { text: "same task" } })
    const path = sessions.get(sessionID).location.directory
    assert.ok(git("-C", path, "branch", "--show-current").startsWith(`${name}/`))
    assert.equal(git("-C", path, "status", "--short"), "?? same.txt")
  }))
  assert.equal(git("status", "--porcelain=v2", "--branch"), status)
})
