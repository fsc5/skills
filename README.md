# Schrottplatz

An OpenCode V2 workflow for taking a change from discussion to a reviewed GitHub pull request. Talk to Bob. He delegates to Skinny Norris for plan review, Peter for implementation and Justus for independent verification.

## One sandbox per project

Use Docker Sandboxes with v3 kit support, Docker Buildx and a running engine. From this checkout:

```sh
./install.sh --kit
```

This stages a self-contained build context in `dist/schrottplatz/`. It uses Docker's `sbx/shell-docker-image:latest` with Git, GitHub CLI and a private Docker Engine. OpenCode **2.5.1** installs and runs as the non-root `agent` user in the `docker` group. Schrottplatz lives in `/etc/opencode`. The image build needs network access. No npm install is needed in each project.

From the project you want to work on:

```sh
sbx secret set openai       # or: sbx secret set anthropic
sbx secret set github       # for GitHub access
sbx run --name my-project /absolute/path/to/schrottplatz/dist/schrottplatz
```

Inside OpenCode, run `/setup-repo` once. Later reconnect with `sbx run --name my-project`. Host user settings aren't copied into a sandbox. Keep shared overrides in the project. Rebuild the kit and create a new sandbox to pick up updated system files.

To check Docker access, run `docker ps` inside the new sandbox without `sudo`. This checks the sandbox's own daemon. Building a local kit with Buildx still requires access to Docker on the host.

The kit declares OpenAI, Anthropic and GitHub API credentials as optional. Check `gh auth status` and Git push access separately: GitHub API access alone doesn't authenticate an SSH remote. Add project-specific toolchains and network destinations as needed in `kit/` before staging. See [Docker kit authoring](https://docs.docker.com/ai/sandboxes/customize/author/build-an-agent/).

For SSH remotes, use local `sbx` 0.48.0+ with [SSH agent forwarding](https://docs.docker.com/ai/sandboxes/configuration/credentials/#ssh-agent) enabled. Run `ssh-add -l` in the same host shell you use to launch `sbx` without sudo. Confirm your key is loaded, then check `ssh-add -l` inside the new sandbox and run `git ls-remote origin HEAD`. The kit requests optional runtime access for `git@github.com` on port 22 and Git signing. Private keys stay on the host.

## Native installation

With OpenCode V2 installed, choose **one**:

```sh
./install.sh --global                     # XDG user config
./install.sh --local /path/to/project     # project .opencode/
```

The installer copies the Markdown definitions and local TypeScript plugin. OpenCode supplies its SDK. Identical files are skipped; conflicting files stop installation before any copies. Review and move conflicting definitions before upgrading. Keep `.opencode/schrottplatz.json`, `.opencode/workflow.md` and `.opencode/skills/verify/` — they are project data. Use `/reload` if needed.

## Running a case

```text
/setup-repo
/feature --quality Add application-specific volume profiles
/oneshot --eco Fix the volume slider resetting on tab change
/quickfire --eco Align the volume labels
/verify Review the staged settings changes
/usage
/usage session
/set-models peter
/maintain-verification
```

| Stage | `/feature` | `/oneshot` |
|---|---|---|
| Bob | Discuss, research, write `docs/features/YYYY-MM-DD-slug.md` | Plan privately |
| Skinny Norris | Challenge plan, then wait for your approval | Skipped |
| Peter | Implement in the workflow's worktree | Same |
| Draft preview | Try Peter's work and request tweaks until you approve it for review | Same |
| Justus | Independently review and verify; up to three correction rounds via Bob | Same |
| Bob | Present results; on separate approval commit, push and open a PR with `gh` | Same |

**`/quickfire`** starts directly with Peter. Start it once, then add small fixes in ordinary replies. Peter uses one branch and shows the result after each change. For web apps he refreshes the running preview, checks the served page and shares its URL or explains what blocked the update. Put preview commands and the public URL in `.opencode/workflow.md` or the project `verify` skill.

Say “Ready for Justus” to start review only. In Quickfire, this hands the same conversation to Bob for the Justus/Peter review loop. You can also say “Verify and open a PR” in Quickfire to publish one PR after the whole batch passes. Draft tweaks don't use up review rounds.

All three commands default to lean handoffs and output. Add `--verbose` before the task for extra evidence. Use `--` to end options. Tool permissions can still prompt. Workflow steps and publication approval are agent instructions, not a transaction enforced by the plugin.

`/setup-repo` interviews you about reporting preferences and writes `.opencode/workflow.md`. It creates a project skill under `.opencode/skills/verify/` with launch instructions, feature-specific observations, regression checks and manual gaps. `/verify` asks Justus for a standalone review. `/maintain-verification` asks Bob to update stale checks and missing coverage in that folder, rerun changed procedures and leave the edits uncommitted. Bob suggests it after substantial changes.

## Parallel workflows

Open **one conversation per task** in the project. Each `/feature`, `/oneshot` or `/quickfire` creates a Git branch and moves its conversation to a separate checkout under `.schrottplatz-worktrees/` before the first model call. Ordinary replies, review and publication stay there. Resume the conversation to continue; running the command again starts a new worktree.

The base is the locally cached `origin/HEAD` target, or the main checkout's committed `HEAD` if there is no remote default. Run `git fetch origin` first to pick up upstream changes. Staged and uncommitted edits stay in the original checkout. Install dependencies in each worktree as needed. Concurrent previews need distinct ports; in a sandbox, publish each additional port separately.

Worktrees are retained, including after publication. Run `git worktree list` to find them. Once a task is merged and its preview stopped, run `git worktree remove <path>` from the main checkout. Git refuses to remove a dirty worktree by default.

## Model choices

`/set-models` uses the same interactive procedure as setup. Use `show`, `reset`, a role or a scope as an argument. Assign each agent a model per profile using available `provider/model#variant` IDs. The variant is optional. Missing cells fall back to global choices in the same column, then native selection. `inherit` explicitly requests native selection.

Each flag selects one column directly for all participating agents: `--eco`, `--balanced` (default), `--quality`, or `--max`. The starting agent reports the selected assignments. Older column names `economy`, `standard`, `advanced`, `maximum` are read as `eco`, `balanced`, `quality`, `max` respectively. New keys take precedence within a file. Run `/set-models show` to review your choices: Bob and Justus no longer automatically use a higher tier.

The plugin reads `$XDG_CONFIG_HOME/opencode/schrottplatz.json` (default `~/.config/opencode/`) then `.opencode/schrottplatz.json` in the active directory. Launch from the project root. For example, to pick quality by default but let Peter inherit on quality tasks:

```json
{
  "defaultProfile": "quality",
  "models": { "peter": { "quality": "inherit" } }
}
```

Profile flags override the default for one workflow. No models are pinned until configured. The plugin checks selected IDs, switches the primary agent's model and sets new subagent calls' models. Follow-ups keep their existing sessions. The finish tool restores a previously selected model if it hasn't been manually changed. If interrupted, the next workflow also attempts cleanup.

## Usage accounting

`/usage` opens a session form with the latest workflow's token breakdown without requesting inference. `/usage session` includes earlier work. Usage comes from OpenCode's cumulative counters for the current session and its direct, non-fork child sessions. Multiple sessions of the same role are grouped. A session is attributed to its current agent, so use a dedicated Bob conversation for accurate session-wide attribution.

The workflow baseline is captured at launch. Bob's finish tool freezes the report at that point in the conversation, excluding subsequent replies. While open, other activity in those sessions also counts. Cache reads, writes and reasoning are separate; don't sum columns as billed tokens. A dash means no positive cost was reported. USD is OpenCode's estimate, not a subscription invoice.

## Development

Use Node 22.21+ and OpenCode 2.5.1:

```sh
npm ci
npm run check
npm test
node tests/smoke.mjs
```

The smoke test installs into a temporary project, starts a loopback OpenCode server, checks all agents and commands and exercises `/usage session` without a provider request. Unit tests simulate routing, restoration and usage across workflows. A live acceptance pass should run all three workflows in a test repository, inspect child model assignments and compare usage against OpenCode before approving a test PR.
