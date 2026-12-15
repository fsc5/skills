import { Plugin } from "@opencode/plugin"
import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

const exec = promisify(execFile)

async function createWorktree(cwd: string, workflow: string) {
  const git = async (...args: string[]) => (await exec("git", args, { cwd })).stdout.trimEnd()
  const list = await git("worktree", "list", "--porcelain", "-z")
  const [main, head] = list.split("\0", 2)
  if (!main.startsWith("worktree ") || !head?.startsWith("HEAD ")) throw Error("Expected a Git checkout with a base commit")
  const root = main.slice("worktree ".length)
  const remote = await git("for-each-ref", "--format=%(symref)", "refs/remotes/origin/HEAD")
  const base = remote || head.slice("HEAD ".length)
  const commit = await git("rev-parse", "--verify", `${base}^{commit}`)
  // Keep the worktrees on the sandbox's shared project mount.
  const parent = join(root, ".schrottplatz-worktrees")
  await mkdir(parent, { recursive: true })
  if (!(await lstat(parent)).isDirectory()) throw Error(`Not a worktree directory: ${parent}`)
  await writeFile(join(parent, ".gitignore"), "*\n", { flag: "wx" }).catch(error => {
    if (error.code !== "EEXIST") throw error
  })
  const id = randomBytes(6).toString("hex")
  const branch = `${workflow}/${id}`
  const directory = join(parent, `${workflow}-${id}`)
  await git("worktree", "add", "-b", branch, directory, commit)
  return { directory, branch, base: remote || "main checkout HEAD", commit, root }
}

const roles = ["bob", "skinny-norris", "peter", "justus"] as const
const profiles = ["eco", "balanced", "quality", "max"] as const
type Profile = typeof profiles[number]
const legacyColumns = new Map<string, Profile>([
  ["economy", "eco"], ["standard", "balanced"], ["advanced", "quality"], ["maximum", "max"],
])
type Role = typeof roles[number]
type Config = { defaultProfile?: Profile; models?: Partial<Record<Role, Record<string, string>>> }

async function config(dir: string): Promise<Config> {
  const path = join(dir, "schrottplatz.json")
  const raw = await readFile(path, "utf8").catch(error => {
    if (error.code === "ENOENT") return "{}"
    throw error
  })
  const value = JSON.parse(raw)
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error(`Invalid ${path}`)
  const table = value.models ?? {}
  if (typeof table !== "object" || Array.isArray(table)) throw Error(`Invalid models in ${path}`)
  for (const [role, row] of Object.entries(table)) {
    if (!roles.includes(role as Role) || !row || typeof row !== "object" || Array.isArray(row)) {
      throw Error(`Invalid model row ${role} in ${path}`)
    }
    for (const [column, ref] of Object.entries(row)) {
      const profile = legacyColumns.get(column) ?? column
      if (!profiles.includes(profile as Profile) || typeof ref !== "string" || !ref) {
        throw Error(`Invalid ${role}.${column} in ${path}`)
      }
      table[role][profile] ??= ref
    }
  }
  return value
}

export function resolve(text: string, global: Config, local: Config, skipSkinny: boolean) {
  let selected: Profile | undefined
  let verbose = false
  for (const word of text.trim().split(/\s+/)) {
    if (!word.startsWith("--") || word === "--") break
    const key = word.slice(2)
    if (key === "verbose") verbose = true
    else if (!selected && profiles.includes(key as Profile)) selected = key as Profile
    else throw Error(`Unknown or conflicting flag: ${word}`)
  }
  const profile = selected ?? local.defaultProfile ?? global.defaultProfile ?? "balanced"
  if (!profiles.includes(profile)) throw Error(`Unknown profile: ${profile}`)
  const models: Record<string, string> = {}
  roles.forEach(role => {
    if (skipSkinny && role === "skinny-norris") return
    const ref = local.models?.[role]?.[profile] ?? global.models?.[role]?.[profile] ?? "inherit"
    if (ref !== "inherit") models[role] = ref
  })
  return { profile, verbose, models }
}

type Usage = { input: number; output: number; reasoning: number; read: number; write: number; cost: number }
type Snapshot = Record<string, Usage & { agent: string }>
const zero = { input: 0, output: 0, reasoning: 0, read: 0, write: 0, cost: 0 }

async function snapshot(ctx: Plugin.Context, sessionID: string): Promise<Snapshot> {
  const result: Snapshot = {}
  const root = await ctx.session.get({ sessionID })
  function record(s: typeof root) {
    const { input, output, reasoning, cache } = s.tokens
    result[s.id] = { agent: s.agent ?? "unknown", input, output, reasoning, ...cache, cost: s.cost }
  }
  record(root)
  let cursor: string | undefined
  do {
    const page = await ctx.session.list(cursor ? { cursor } : { parentID: sessionID })
    for (const child of page.data) if (!child.fork) record(child)
    cursor = page.cursor.next ?? undefined
  } while (cursor)
  return result
}

export function report(now: Snapshot, before: Snapshot = {}) {
  const rows = new Map<string, Usage>()
  const total = { ...zero }
  for (const [id, current] of Object.entries(now)) {
    const prior = before[id] ?? zero
    const row = rows.get(current.agent) ?? { ...zero }
    for (const key of Object.keys(zero) as (keyof Usage)[]) {
      const delta = current[key] - prior[key]
      if (delta < 0) throw Error("Session counters reset; use /usage session")
      row[key] += delta
      total[key] += delta
    }
    if (Object.values(row).some(Boolean)) rows.set(current.agent, row)
  }
  rows.set("Total", total)
  return ["Agent | Input | Output | Reasoning | Cache read | Cache write | USD (reported)",
    "---|---:|---:|---:|---:|---:|---:",
    ...Array.from(rows, ([name, r]) =>
      `${name} | ${r.input} | ${r.output} | ${r.reasoning} | ${r.read} | ${r.write} | ${r.cost ? r.cost.toFixed(5) : "—"}`),
  ].join("\n")
}

type Run = {
  before: Snapshot
  models: Record<string, string>
  draft?: boolean
  handoff?: Snapshot[string]
  final?: string
  restore?: { id: string; providerID: string; variant?: string }
}

export default Plugin.define({
  id: "schrottplatz",
  async setup(ctx) {
    const run = async (id: string) => await ctx.storage.get(id) as Run | undefined
    async function select(sessionID: string, agent: "bob" | "peter", state: Run) {
      await ctx.session.switchAgent({ sessionID, agent })
      const ref = state.models[agent]
      if (ref) {
        const [base, variant] = ref.split("#")
        const slash = base.indexOf("/")
        await ctx.session.switchModel({ sessionID, model: {
          providerID: base.slice(0, slash), id: base.slice(slash + 1), variant,
        } })
      } else if (state.handoff && state.restore) {
        await ctx.session.switchModel({ sessionID, model: state.restore })
      }
    }
    async function workflowUsage(id: string, state: Run) {
      const now = await snapshot(ctx, id)
      if (!state.handoff) return report(now, state.before)
      // The primary session's cumulative counters span both agents.
      now.draft = state.handoff
      return report(now, { ...state.before, draft: state.before[id], [id]: state.handoff })
    }
    async function finish(sessionID: string) {
      const state = await run(sessionID)
      if (!state || state.final) return
      const final = await workflowUsage(sessionID, state)
      if (state.restore) {
        const { model } = await ctx.session.get({ sessionID })
        if (model && `${model.providerID}/${model.id}${model.variant ? "#" + model.variant : ""}` === state.models[state.draft ? "peter" : "bob"]) {
          await ctx.session.switchModel({ sessionID, model: state.restore })
        }
      }
      await ctx.storage.set(sessionID, { before: {}, models: {}, final })
    }
    async function usage(id: string, all = false) {
      const state = await run(id)
      if (!all && !state) return "No workflow recorded. Use /usage session."
      if (!all && state?.final) return state.final
      return !all && state ? workflowUsage(id, state) : report(await snapshot(ctx, id))
    }
    await ctx.tool.transform(editor => {
      editor.add({
        name: "quickfire_review",
        description: "Peter only: hand the Quickfire batch to Bob after explicit user approval for review.",
        input: { type: "object", properties: {}, additionalProperties: false },
        async execute(_, { sessionID }) {
          const state = await run(sessionID)
          if (!state?.draft) throw Error("No active Quickfire draft")
          state.handoff = (await snapshot(ctx, sessionID))[sessionID]
          state.draft = false
          await select(sessionID, "bob", state)
          await ctx.storage.set(sessionID, state)
          return { content: "Bob: continue Quickfire at review step 3. Check the user's actual review and publication instructions." }
        },
      })
      editor.add({
        name: "schrottplatz_usage",
        description: "Read workflow usage. Set finish=true only after publication or when ending the workflow to release model overrides.",
        input: { type: "object", properties: { finish: { type: "boolean" } }, additionalProperties: false },
        async execute(input, context) {
          if ((input as { finish?: boolean }).finish) await finish(context.sessionID)
          return { content: await usage(context.sessionID) }
        },
      })
    })
    await ctx.tool.hook("execute.before", async event => {
      if (event.tool !== "subagent" || event.agent !== "bob") return
      const input = event.input as { agent: string; sessionID?: string; model?: string }
      if (input.sessionID) return
      const ref = (await run(event.sessionID))?.models[input.agent]
      if (ref) input.model = ref
    })
    await ctx.command.transform(editor => {
      editor.add({
        name: "usage", description: "Token breakdown for this workflow or /usage session",
        async execute({ sessionID, prompt }) {
          const arg = prompt.text.trim()
          if (arg && arg !== "session") throw Error("Expected /usage [session]")
          const text = await usage(sessionID, arg === "session")
          await ctx.session.form.create({
            sessionID, title: arg ? "Session usage" : "Workflow usage",
            fields: [{ key: "close", type: "boolean", title: "Close", description: text, default: true }],
          })
        },
      })
      for (const [name, description] of Object.entries({
        feature: "Plan and review before implementation",
        oneshot: "Implement without plan approval",
        quickfire: "Send small fixes straight to Peter, then review the batch for one PR",
      })) {
        editor.add({
          name, description,
          async execute({ sessionID, prompt, delivery }) {
            const global = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
            const settings = await Promise.all([
              config(join(global, "opencode")), config(join(ctx.location.directory, ".opencode")),
            ])
            const { profile, verbose, models } = resolve(prompt.text, ...settings, name !== "feature")
            const catalog = (await ctx.model.list()).data
            for (const ref of Object.values(models)) {
              const valid = catalog.some(m => {
                const base = `${m.providerID}/${m.id}`
                return ref === base || m.variants.some(v => ref === `${base}#${v.id}`)
              })
              if (!valid) throw Error(`Unavailable model ${ref}. Run /set-models.`)
            }
            const tree = await createWorktree(ctx.location.directory, name)
            await finish(sessionID)
            await ctx.session.move({ sessionID, directory: tree.directory })
            const current = await ctx.session.get({ sessionID })
            if (current.location.directory !== tree.directory) {
              throw Error(`Session did not move to ${tree.directory}. No task started; check git worktree list.`)
            }
            const before = await snapshot(ctx, sessionID)
            const previous = current.model
            const draft = name === "quickfire"
            const state = { before, models, draft, ...((models.bob || draft && models.peter) && previous ? { restore: previous } : {}) }
            await select(sessionID, draft ? "peter" : "bob", state)
            await ctx.storage.set(sessionID, state)
            const mode = `Schrottplatz /${name} · ${profile} · ${verbose ? "verbose" : "lean"}`
            const assignments = roles.filter(role => name === "feature" || role !== "skinny-norris")
              .map(role => `${role}: ${models[role] ?? "inherit"}`).join(" · ")
            try {
              const instructions = draft ? "Peter: implement directly and show the refreshed result." : "Follow Bob's workflow."
              const workspace = `Work only in ${tree.directory} on ${tree.branch}, already created from ${tree.base} at ${tree.commit}. Keep this worktree for all follow-ups and delegates. If project instructions are missing, read them from ${tree.root}/.opencode. Never switch branches or replace another worktree's preview.`
              await ctx.session.prompt({ ...prompt, sessionID, delivery, text: `${prompt.text}\n\n${mode}. ${instructions} Leading flags are options. ${workspace} Start with this one-line configuration summary:\n${profile} · ${assignments} · ${tree.branch}` })
            } catch (error) {
              await finish(sessionID)
              throw error
            }
          },
        })
      }
    })
  },
})
