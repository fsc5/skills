---
description: Configure Schrottplatz per-role model profiles for /setup-repo and /set-models
---
Read global `${XDG_CONFIG_HOME:-$HOME/.config}/opencode/schrottplatz.json` and project `.opencode/schrottplatz.json` if present. Work at the OpenCode project root. Project values override individual global cells. Ask which scope to edit (default project; a Docker sandbox has its own home). `show` is read-only. `reset` removes only selected overrides.

Discover the available models and reasoning variants using OpenCode's models tool. Never invent IDs, expose credentials, or assume a provider is connected. Propose a table with rows `bob`, `skinny-norris`, `peter`, `justus` and columns `eco`, `balanced`, `quality`, `max`. Each flag selects that exact column for every participating role. Default to `balanced`. Allow repeated cells and `inherit` (native selection). Discuss changes to one role if requested. Confirm the table and default profile before saving. Existing custom choices win over recommendations.

When reading older tables, rename economy → eco, standard → balanced, advanced → quality, maximum → max for every row. Explicit new keys win. On save, write only the new keys in the selected scope, preserving missing cells as missing so global overrides still work.

Write strict JSON, preserving unrelated values. Example partial override:

```json
{
  "defaultProfile": "balanced",
  "models": {
    "peter": { "balanced": "inherit" }
  }
}
```

Use exact `provider/model` or `provider/model#variant` strings. Validate JSON after saving. Show effective settings. Changes apply at the next workflow launch. Never write provider secrets or modify native provider configuration.
