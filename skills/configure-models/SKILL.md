---
description: Configure Schrottplatz per-role model tiers for /setup-repo and /set-models
---
Read global `${XDG_CONFIG_HOME:-$HOME/.config}/opencode/schrottplatz.json` and project `.opencode/schrottplatz.json` if present. Work at the OpenCode project root. Project values override individual global cells. Ask which scope to edit (default project; a Docker sandbox has its own home). `show` is read-only. `reset` removes only selected overrides.

Discover the available models and reasoning variants using OpenCode's models tool. Never invent IDs, expose credentials, or assume a provider is connected. Propose a table with all rows `bob`, `skinny-norris`, `peter`, `justus` and columns `economy`, `standard`, `advanced`, `maximum`. Prefer capable inexpensive models for economy, reasoning for planners and independent model families for implementation and review when available. Allow repeated cells and `inherit` (native selection). Discuss changes to one role if requested. Confirm the table and default profile before saving. Existing custom choices win over recommendations.

Profile → tiers in Bob / Skinny / Peter / Justus order:
- eco: standard / economy / economy / standard
- balanced (default): advanced / standard / standard / advanced
- quality: advanced / advanced / advanced / maximum
- max: maximum for everyone

Write strict JSON, preserving unrelated values. Example partial override:

```json
{
  "defaultProfile": "balanced",
  "models": {
    "peter": { "standard": "inherit" }
  }
}
```

Use exact `provider/model` or `provider/model#variant` strings. Validate JSON after saving. Show effective settings. Changes apply at the next workflow launch. Never write provider secrets or modify native provider configuration.
