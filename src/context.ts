/**
 * Conversation helpers for the server part. Everything here is pure so it can be tested
 * without a running app: reading the session stays the caller's job.
 */

export interface Turn {
  role: "user" | "assistant"
  text: string
}

interface MessagePart {
  type?: unknown
  text?: unknown
}

interface MessageLike {
  type?: unknown
  text?: unknown
  content?: unknown
}

/** Longest one turn may be before it is shortened to its end. */
const TURN_CHARS = 2000

function partText(part: unknown): string {
  if (!part || typeof part !== "object") return ""
  const value = part as MessagePart
  if (value.type !== "text" || typeof value.text !== "string") return ""
  return value.text.trim()
}

/**
 * The text of one stored message. Assistant messages keep only their text parts: tool calls
 * and reasoning are noise for a rewrite, and can dwarf the sentence the user refers to.
 */
function messageText(message: MessageLike): string {
  if (message.type === "assistant") {
    if (!Array.isArray(message.content)) return ""
    return message.content.map(partText).filter(Boolean).join("\n")
  }
  if (typeof message.text !== "string") return ""
  return message.text.trim()
}

/** Keeps the end of a long text: conclusions and identifiers usually sit there. */
function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text
  if (limit <= 0) return ""
  if (limit === 1) return "…"
  return `…${text.slice(text.length - (limit - 1))}`
}

/**
 * The newest `limit` user/assistant turns whose total stays within `maxChars`.
 * A single turn longer than the budget is shortened instead of dropped.
 */
export function extractTurns(
  messages: readonly unknown[],
  limit: number,
  maxChars: number,
): Turn[] {
  const turns: Turn[] = []

  for (const raw of messages) {
    if (!raw || typeof raw !== "object") continue
    const message = raw as MessageLike
    if (message.type !== "user" && message.type !== "assistant") continue
    const text = messageText(message)
    if (!text) continue
    turns.push({ role: message.type, text })
  }

  const budget = Math.max(0, maxChars)
  if (limit <= 0 || budget === 0) return []

  const newest = turns.slice(-limit)
  const kept: Turn[] = []
  const perTurn = Math.min(TURN_CHARS, budget)
  let used = 0

  for (let index = newest.length - 1; index >= 0; index -= 1) {
    const text = shorten(newest[index].text, perTurn)
    if (kept.length > 0 && used + text.length > budget) break
    kept.unshift({ role: newest[index].role, text })
    used += text.length
  }

  return kept
}

export function formatConversation(turns: readonly Turn[]): string {
  return turns.map((turn) => `[${turn.role}]\n${turn.text}`).join("\n\n")
}

/**
 * Reads the session's own context and formats it for the meta prompt.
 * Reading must never fail an enhancement: a missing session, a session on another server or
 * an older host degrades to no conversation.
 */
export async function readConversation(input: {
  sessionID: string | undefined
  limit: number
  maxChars: number
  load: (sessionID: string) => Promise<readonly unknown[]>
  log?: (message: string, extra?: unknown) => void
}): Promise<string> {
  const { sessionID, limit, maxChars, load, log } = input
  if (!sessionID || limit <= 0 || maxChars <= 0) return ""

  try {
    const messages = await load(sessionID)
    const turns = extractTurns(messages, limit, maxChars)
    log?.("context", { sessionID, messages: messages.length, turns: turns.length })
    return formatConversation(turns)
  } catch (error) {
    log?.("context unavailable", error)
    return ""
  }
}
