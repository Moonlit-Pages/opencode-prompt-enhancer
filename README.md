# opencode-prompt-enhancer

English | [Chinese](README.zh-CN.md)

An OpenCode Desktop plugin that adds **Enhance** / **Undo** pills above the composer.

- **Enhance** reads the prompt, asks the model selected in the conversation to rewrite it into a
  structured prompt (goal, context, requirements, output format, constraints, acceptance
  criteria), and puts the result back into the composer for editing.
- **Undo** steps back through the versions of that session. Manual edits are snapshotted
  before each enhance/undo, so they are not lost.
- Clicking **Enhance** again refines the current (possibly edited) version.

The pill is the official `ComposerPill` extension point. It sits in the row above the
composer, beside the app's background-work and todo pills.

Requires OpenCode Desktop with plugin API 2.5.1 (`@opencode/plugin`).

## Layout

```
src/
├─ index.ts          server part: RPC registration + model call
├─ rpc.ts            RPC contract shared by server and GUI
├─ prompt.ts         meta prompt, output cleaning, locale detection
├─ context.ts        session history read + formatting for the meta prompt
├─ options.ts        option parsing and defaults
├─ gui.tsx           ./gui-experimental entry: pills, commands, actions
└─ gui/history.ts    per-session version stack
tests/
└─ context.test.mjs  context, prompt and identifier-preservation checks
```

## Build

```bash
npm install
npm run build          # dist/gui-experimental.cjs
npm run dev            # rebuild on change
npm test               # node --test, no app needed
npx tsc --noEmit       # typecheck
```

## Install

```bash
git clone https://github.com/Moonlit-Pages/opencode-prompt-enhancer.git
cd opencode-prompt-enhancer
npm install
npm run build          # produces dist/gui-experimental.cjs
```

Then register the checkout in your OpenCode config (global `~/.config/opencode/opencode.jsonc`
or a project `opencode.jsonc`):

```jsonc
{
  "plugins": [
    {
      "package": "/absolute/path/to/opencode-prompt-enhancer",
      "options": {
        "keybind": "mod+alt+e",
        "undoKeybind": "mod+alt+z",
        "maxInputChars": 12000,
        "timeoutMs": 45000,
        "historyLimit": 20
      }
    }
  ]
}
```

The path must be absolute and point at the directory. On Windows use forward slashes,
for example `C:/tools/opencode-prompt-enhancer`.

Config changes and `vite build --watch` reload the plugin live. The desktop app reads
`opencode.json(c)` only; `cli.json` is for the terminal UI.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `model` | `null` | Fixed enhancement model `{ providerID, id, variant? }`; null uses the composer's model |
| `fallbackModel` | `null` | Retried once when the selected model cannot run a plain text generation |
| `sections` | Goal / Context and assumptions / Requirements / Output format / Constraints / Acceptance criteria | Section headings for the rewritten prompt. With a Chinese UI the built-in defaults use their Chinese equivalents |
| `minWords` / `maxWords` | `150` / `600` | Length guidance written into the meta prompt |
| `maxInputChars` | `12000` | Refuse longer inputs before any model call |
| `timeoutMs` | `45000` | Abort the RPC and show a timeout toast |
| `historyLimit` | `20` | Versions kept per session |
| `contextMessages` | `12` | Earlier messages read per enhancement; `0` disables reading history |
| `contextChars` | `8000` | Characters of that conversation kept; `0` disables reading history |
| `keybind` | `mod+alt+e` | Enhance shortcut, editable in Settings > Shortcuts |
| `undoKeybind` | `mod+alt+z` | Undo shortcut |
| `debug` | `false` | Log generation timing/shape to the server log |

## Session context

A prompt like "run step P1" only means something together with the earlier turns. On every
enhance the server part reads the session's own context
(`ctx.session.context({ sessionID })`, the messages the model itself would see), keeps the
newest `contextMessages` user/assistant text turns within `contextChars`, and passes them to
the model as a `<conversation>` block ahead of `<original>`.

What the meta prompt then requires:

- Resolve references such as "it", "this", "that one", "the plan above", and identifiers such
  as `P0`, `P1`, `Step 2` or `Option B`.
- Keep every identifier exactly as written — never renumber, rename, reorder or drop one.
- When an identifier is defined earlier, keep it and add its meaning on first use, for example
  `Run P1 (P1 = migrate the old API to v2)`.
- Respect progress: do not propose work the conversation shows as done.
- If a reference is still undefined, keep it verbatim and list it under assumptions rather
  than inventing a meaning.

Only text is kept: tool calls, reasoning, shell output and synthetic/system notes are dropped,
and a single very long turn is shortened from the front so its end (where conclusions and
identifiers usually are) survives. If the session cannot be read — a remote server, a session
that is gone, an older host — the enhancement still runs, without a conversation block, and
logs `context unavailable` when `debug` is on.

## How versions work

Each session (`session.key`) has a stack of `original` / `manual` / `enhanced` entries.

- Before enhance or undo, the current composer text is recorded as a `manual` entry when it
  differs from the stack cursor.
- Enhance appends the model result and moves the cursor.
- Undo steps the cursor back and writes that version into the composer.
- Clearing the composer (for example after sending) resets that session's stack.
- Stacks are in window memory; a window reload loses them, while the composer draft stays.

## Smoke test

The RPC can be exercised without the UI:

```bash
node test-rpc.mjs                       # no session: no conversation block
node test-rpc.mjs <sessionID> "Run P1"  # reads that session's earlier turns
```

It discovers the running service, calls `prompt-enhancer.enhance`, prints the result and
writes it to `test-out.md`. It uses the server's default model unless the request passes one.

## Tests

```bash
npm test
```

Covers turn extraction (user/assistant text only, newest turns, per-turn shortening), budget
limits, graceful failure when the session cannot be read, and that `Run P1` keeps `P1`
verbatim while the conversation that defines it is passed to the model.

## Known limits

- `experimental.generate.text` is stateless and non-streaming; a click waits for the full reply.
- The API has no `temperature`, `max_tokens` or `system` parameter; length is prompt-guided.
- The server cannot cancel the provider request beyond aborting the HTTP call.
- Inline `@file` mentions may become plain text after `setText`; attached file chips are kept.
- History is per window process, not persisted.
- The pill row only exists on a real session's screen. The "New session" page is a draft-only
  route (no `MountedSession`, no `SessionScreen`, no pill lane), so no `ComposerPill` can be
  shown there, and the plugin has no API to read or replace the draft's text. Send the first
  message to create the session; the pill then renders on that session's screen.
- The RPC runs on the server that runs the plugin. A session opened from a remote server may
  not be readable there; the enhancement then runs without conversation context.

## License

MIT. See [LICENSE](LICENSE).
