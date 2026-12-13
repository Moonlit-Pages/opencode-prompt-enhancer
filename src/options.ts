export interface ModelRef {
  providerID: string
  id: string
  variant?: string
}

export interface EnhancerOptions {
  /** Model used when the composer has no selection. Null means the server default. */
  model: ModelRef | null
  /** Retried once when the selected model cannot run a plain text generation. */
  fallbackModel: ModelRef | null
  /** Section headings the enhanced prompt should contain. */
  sections: string[]
  minWords: number
  maxWords: number
  /** Inputs above this many characters are refused before any model call. */
  maxInputChars: number
  /** Client-side and server-side request timeout. */
  timeoutMs: number
  /** Versions kept per session. */
  historyLimit: number
  /** Earlier messages read from the session for one enhancement; 0 turns context reading off. */
  contextMessages: number
  /** Total characters of that conversation kept; 0 turns context reading off. */
  contextChars: number
  keybind: string
  undoKeybind: string
  debug: boolean
}

export const DEFAULT_SECTIONS = [
  "目标",
  "背景与假设",
  "要求",
  "输出格式",
  "约束",
  "验收标准",
]

const DEFAULTS: EnhancerOptions = {
  model: null,
  fallbackModel: null,
  sections: DEFAULT_SECTIONS,
  minWords: 150,
  maxWords: 600,
  maxInputChars: 12000,
  timeoutMs: 45000,
  historyLimit: 20,
  contextMessages: 12,
  contextChars: 8000,
  keybind: "mod+alt+e",
  undoKeybind: "mod+alt+z",
  debug: false,
}

function number(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function modelRef(value: unknown): ModelRef | null {
  if (!value || typeof value !== "object") return null
  const raw = value as Record<string, unknown>
  const providerID = raw.providerID
  const id = raw.id
  if (typeof providerID !== "string" || typeof id !== "string") return null
  if (!providerID || !id) return null
  return {
    providerID,
    id,
    variant: typeof raw.variant === "string" ? raw.variant : undefined,
  }
}

function sectionList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback
  const sections = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
  return sections.length > 0 ? sections : fallback
}

export function readOptions(raw: Record<string, any> | undefined): EnhancerOptions {
  const source = raw ?? {}
  return {
    model: modelRef(source.model),
    fallbackModel: modelRef(source.fallbackModel),
    sections: sectionList(source.sections, DEFAULT_SECTIONS),
    minWords: number(source.minWords, DEFAULTS.minWords, 40, 2000),
    maxWords: number(source.maxWords, DEFAULTS.maxWords, 80, 4000),
    maxInputChars: number(source.maxInputChars, DEFAULTS.maxInputChars, 200, 200000),
    timeoutMs: number(source.timeoutMs, DEFAULTS.timeoutMs, 5000, 300000),
    historyLimit: number(source.historyLimit, DEFAULTS.historyLimit, 2, 100),
    contextMessages: number(source.contextMessages, DEFAULTS.contextMessages, 0, 200),
    contextChars: number(source.contextChars, DEFAULTS.contextChars, 0, 200000),
    keybind: typeof source.keybind === "string" && source.keybind ? source.keybind : DEFAULTS.keybind,
    undoKeybind:
      typeof source.undoKeybind === "string" && source.undoKeybind
        ? source.undoKeybind
        : DEFAULTS.undoKeybind,
    debug: source.debug === true,
  }
}
