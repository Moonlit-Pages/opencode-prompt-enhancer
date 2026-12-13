import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { registerHooks } from "node:module"
import test from "node:test"
import { fileURLToPath } from "node:url"

// The sources use bundler-style extensionless imports, as the plugin host and Vite resolve
// them. Plain Node needs the extension, so the tests add it while resolving.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !/\.(ts|tsx|js|mjs|cjs|json)$/.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL)
      if (existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

const { extractTurns, formatConversation, readConversation } = await import("../src/context.ts")
const { buildMetaPrompt, cleanOutput } = await import("../src/prompt.ts")
const { readOptions } = await import("../src/options.ts")

const options = readOptions(undefined)

const assistant = (text) => ({
  type: "assistant",
  id: "m",
  time: { created: 0 },
  agent: "build",
  model: { providerID: "p", id: "m" },
  content: [{ type: "text", text }],
})

const user = (text) => ({ type: "user", id: "m", time: { created: 0 }, text })

test("extractTurns keeps user and assistant text only", () => {
  const turns = extractTurns(
    [
      user("先给个升级建议"),
      assistant("## 升级建议\n\nP0 = 升级依赖\nP1 = 把旧接口迁移到 v2"),
      { type: "synthetic", text: "tool result", id: "s", time: { created: 0 } },
      { type: "assistant", id: "a", time: { created: 0 }, content: [
        { type: "reasoning", text: "thinking…" },
        { type: "tool", name: "read", state: { status: "completed" } },
      ] },
    ],
    10,
    8000,
  )

  assert.deepEqual(turns, [
    { role: "user", text: "先给个升级建议" },
    { role: "assistant", text: "## 升级建议\n\nP0 = 升级依赖\nP1 = 把旧接口迁移到 v2" },
  ])
})

test("extractTurns keeps the newest turns and the end of a long one", () => {
  const two = extractTurns(
    [user("一".repeat(50)), assistant("二".repeat(50)), user("三".repeat(50))],
    2,
    120,
  )
  assert.deepEqual(two.map((turn) => turn.role), ["assistant", "user"])

  const one = extractTurns(
    [user("一".repeat(50)), assistant("二".repeat(50)), user("三".repeat(50))],
    2,
    80,
  )
  assert.equal(one.length, 1)
  assert.equal(one[0].role, "user")
  assert.equal(one[0].text, "三".repeat(50))

  const long = extractTurns([user(`开头${"四".repeat(300)}结论${"P1 = 迁移接口"}`)], 1, 100)
  assert.equal(long.length, 1)
  assert.ok(long[0].text.length <= 100)
  assert.ok(long[0].text.startsWith("…"))
  assert.ok(long[0].text.endsWith("P1 = 迁移接口"))
})

test("extractTurns can be turned off", () => {
  assert.deepEqual(extractTurns([user("hi")], 0, 8000), [])
  assert.deepEqual(extractTurns([user("hi")], 10, 0), [])
})

test("formatConversation labels each turn", () => {
  assert.equal(
    formatConversation([{ role: "user", text: "请执行P1" }, { role: "assistant", text: "P1 = 迁移接口" }]),
    "[user]\n请执行P1\n\n[assistant]\nP1 = 迁移接口",
  )
})

test("readConversation degrades to nothing when the session cannot be read", async () => {
  const events = []
  const failed = await readConversation({
    sessionID: "ses_x",
    limit: 10,
    maxChars: 1000,
    load: async () => {
      throw new Error("no such session")
    },
    log: (message) => events.push(message),
  })

  assert.equal(failed, "")
  assert.deepEqual(events, ["context unavailable"])
  assert.equal(
    await readConversation({ sessionID: undefined, limit: 10, maxChars: 1000, load: async () => [] }),
    "",
  )
})

test("readConversation reads and formats the session context", async () => {
  const asked = []
  const conversation = await readConversation({
    sessionID: "ses_x",
    limit: 10,
    maxChars: 1000,
    load: async (sessionID) => {
      asked.push(sessionID)
      return [user("给个建议"), assistant("P1 = 把旧接口迁移到 v2")]
    },
  })

  assert.deepEqual(asked, ["ses_x"])
  assert.equal(conversation, "[user]\n给个建议\n\n[assistant]\nP1 = 把旧接口迁移到 v2")
})

test("buildMetaPrompt carries the conversation and keeps P1 verbatim", () => {
  const prompt = buildMetaPrompt(
    "请执行P1",
    { locale: "zh-CN", context: "[assistant]\nP0 = 升级依赖\nP1 = 把旧接口迁移到 v2" },
    options,
  )

  assert.match(prompt, /<conversation>\n\[assistant\]\nP0 = 升级依赖\nP1 = 把旧接口迁移到 v2\n<\/conversation>/)
  assert.ok(
    prompt.indexOf("<conversation>\n[assistant]") < prompt.indexOf("<original>\n请执行P1"),
  )
  assert.match(prompt, /<original>\n请执行P1\n<\/original>/)
  // The identifier stays exactly as typed, and the rules ask for its meaning.
  assert.match(prompt, /P0, P1, P0 ~ P1/)
  assert.match(prompt, /执行 P1（P1 = /)
  assert.match(prompt, /Reflect progress/)
  assert.doesNotMatch(prompt, /No conversation is available/)
})

test("buildMetaPrompt says so when no conversation was read", () => {
  const prompt = buildMetaPrompt("请执行P1", { locale: "zh-CN" }, options)

  assert.doesNotMatch(prompt, /<conversation>/)
  assert.match(prompt, /No conversation is available/)
  assert.match(prompt, /<original>\n请执行P1\n<\/original>/)
})

test("cleanOutput still unwraps the delimiters", () => {
  assert.equal(cleanOutput("<enhanced>## 目标\n\n执行 P1</enhanced>"), "## 目标\n\n执行 P1")
  assert.equal(cleanOutput("```md\n执行 P1\n```"), "执行 P1")
})
