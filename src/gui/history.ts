export type EntryKind = "original" | "manual" | "enhanced"

export interface Entry {
  text: string
  kind: EntryKind
  at: number
}

interface Stack {
  entries: Entry[]
  cursor: number
}

const stacks = new Map<string, Stack>()

function trim(stack: Stack, limit: number) {
  const removed = stack.entries.length - limit
  if (removed <= 0) return

  stack.entries = stack.entries.slice(removed)
  stack.cursor = Math.max(0, stack.cursor - removed)
}

function stackFor(key: string, seed: string, limit: number): Stack {
  const existing = stacks.get(key)
  if (existing) return existing

  const created: Stack = {
    entries: [{ text: seed, kind: "original", at: Date.now() }],
    cursor: 0,
  }
  stacks.set(key, created)
  trim(created, limit)
  return created
}

/**
 * Saves the text the user currently sees as a manual version when it differs from
 * the stack's cursor. Called before every enhance and undo so edits are never lost.
 */
export function recordBefore(key: string, current: string, limit: number) {
  const stack = stackFor(key, current, limit)
  if (stack.entries[stack.cursor].text === current) return

  stack.entries = stack.entries.slice(0, stack.cursor + 1)
  stack.entries.push({ text: current, kind: "manual", at: Date.now() })
  stack.cursor = stack.entries.length - 1
  trim(stack, limit)
}

export function pushEnhanced(
  key: string,
  current: string,
  result: string,
  limit: number,
) {
  recordBefore(key, current, limit)
  const stack = stackFor(key, current, limit)

  stack.entries = stack.entries.slice(0, stack.cursor + 1)
  stack.entries.push({ text: result, kind: "enhanced", at: Date.now() })
  stack.cursor = stack.entries.length - 1
  trim(stack, limit)
}

/**
 * Snapshots the current text first, then steps back one version. Returns undefined
 * when there is nothing older. The snapshot keeps an edited version undoable.
 */
export function undoVersion(
  key: string,
  current: string,
  limit: number,
): string | undefined {
  const stack = stacks.get(key)
  if (!stack) return undefined

  recordBefore(key, current, limit)
  if (stack.cursor <= 0) return undefined

  stack.cursor -= 1
  return stack.entries[stack.cursor].text
}

export function canUndo(key: string, current: string): boolean {
  const stack = stacks.get(key)
  if (!stack) return false
  return stack.cursor > 0 || stack.entries[stack.cursor].text !== current
}

/**
 * The nearest enhanced version at or below the cursor, used as refinement context.
 * Undone-to-original stacks return undefined.
 */
export function previousEnhanced(key: string, current: string): string | undefined {
  const stack = stacks.get(key)
  if (!stack) return undefined
  if (stack.entries[stack.cursor].kind === "original") return undefined

  for (let index = stack.cursor; index >= 0; index -= 1) {
    const entry = stack.entries[index]
    if (entry.kind === "enhanced" && entry.text !== current) return entry.text
  }
  return undefined
}

export function resetStack(key: string) {
  stacks.delete(key)
}
