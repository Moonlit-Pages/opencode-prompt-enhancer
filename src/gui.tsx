import { createSignal } from "solid-js"
import { Command, ComposerPill, Plugin } from "@opencode/plugin/gui"
import { readOptions } from "./options"
import { detectLocale } from "./prompt"
import { Enhancer } from "./rpc"
import {
  canUndo,
  previousEnhanced,
  pushEnhanced,
  resetStack,
  undoVersion,
} from "./gui/history"

type Ctx = Parameters<Plugin.Setup>[0]

const en = {
  "promptEnhancer.enhance": "Enhance",
  "promptEnhancer.enhancing": "Enhancing…",
  "promptEnhancer.enhanceTitle": "Rewrite the prompt with the current model ({{keys}})",
  "promptEnhancer.undo": "Undo",
  "promptEnhancer.undoTitle": "Back to the previous prompt version ({{keys}})",
  "promptEnhancer.empty": "Type a prompt first",
  "promptEnhancer.tooLong": "Prompt is too long",
  "promptEnhancer.tooLongDescription": "{{count}} characters, limit {{max}}",
  "promptEnhancer.commandOnly": "Shell commands are not enhanced",
  "promptEnhancer.done": "Prompt enhanced",
  "promptEnhancer.doneDescription": "Edit it, or undo to go back",
  "promptEnhancer.failed": "Enhancement failed",
  "promptEnhancer.timeout": "Enhancement timed out",
  "promptEnhancer.emptyResult": "The model returned no usable text",
  "promptEnhancer.switched": "Session changed, result discarded",
  "promptEnhancer.command.enhance": "Enhance current prompt",
  "promptEnhancer.command.undo": "Undo prompt enhancement",
}

const zh = {
  "promptEnhancer.enhance": "增强",
  "promptEnhancer.enhancing": "增强中…",
  "promptEnhancer.enhanceTitle": "用当前模型把提示词写得更完整（{{keys}}）",
  "promptEnhancer.undo": "撤销",
  "promptEnhancer.undoTitle": "回到上一版提示词（{{keys}}）",
  "promptEnhancer.empty": "请先输入提示词",
  "promptEnhancer.tooLong": "提示词太长",
  "promptEnhancer.tooLongDescription": "当前 {{count}} 字，上限 {{max}}",
  "promptEnhancer.commandOnly": "Shell 命令不参与增强",
  "promptEnhancer.done": "提示词已增强",
  "promptEnhancer.doneDescription": "可以继续修改，或点撤销回退",
  "promptEnhancer.failed": "提示词增强失败",
  "promptEnhancer.timeout": "增强超时",
  "promptEnhancer.emptyResult": "模型没有返回有效内容",
  "promptEnhancer.switched": "会话已切换，结果未应用",
  "promptEnhancer.command.enhance": "增强当前提示词",
  "promptEnhancer.command.undo": "撤销提示词增强",
}

const definition = Plugin.define({
  i18n: {
    en,
    "zh-CN": zh,
    "zh-Hans": zh,
  },
})

function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>
    if (typeof value.message === "string") return value.message
    if (typeof value.reason === "string") return value.reason
    if (typeof value.type === "string") return value.type
  }
  const text = String(error)
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

export const setup: Plugin.Setup<typeof definition> = (ctx: Ctx) => {
  const options = readOptions(ctx.options)
  const [busy, setBusy] = createSignal<ReadonlySet<string>>(new Set())
  const [version, setVersion] = createSignal(0)

  const keys = (bind: string) => ctx.keybinds.keys(bind).join("+")

  function markBusy(key: string, value: boolean) {
    setBusy((previous) => {
      const next = new Set(previous)
      if (value) next.add(key)
      else next.delete(key)
      return next
    })
  }

  function toast(title: string, description?: string) {
    ctx.toast.show({ title, description, variant: "error" })
  }

  async function enhance(key: string) {
    const session = ctx.sessions.current()
    const composer = ctx.screen.current()?.composer

    if (!session || !composer || session.key !== key) return
    if (busy().has(key)) return

    const current = composer.text()
    const text = current.trim()

    if (!text) {
      ctx.toast.show({ title: ctx.t("promptEnhancer.empty") })
      return
    }
    if (text.startsWith("!")) {
      ctx.toast.show({ title: ctx.t("promptEnhancer.commandOnly") })
      return
    }
    if (text.length > options.maxInputChars) {
      toast(
        ctx.t("promptEnhancer.tooLong"),
        ctx.t("promptEnhancer.tooLongDescription", {
          count: text.length,
          max: options.maxInputChars,
        }),
      )
      return
    }

    markBusy(key, true)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs)

    try {
      const selected = composer.model()
      const model = selected
        ? {
            providerID: selected.providerID,
            id: selected.modelID,
            variant: selected.variant,
          }
        : (options.model ?? undefined)

      const result = (await ctx.client.rpc(Enhancer).enhance(
        {
          text,
          model,
          previous: previousEnhanced(key, text),
          locale: detectLocale(text),
          sessionID: session.id,
        },
        { signal: controller.signal },
      )) as { text: string }

      if (ctx.sessions.current()?.key !== key) {
        ctx.toast.show({ title: ctx.t("promptEnhancer.switched") })
        return
      }

      pushEnhanced(key, text, result.text, options.historyLimit)
      composer.setText(result.text)
      composer.focus()
      setVersion((value) => value + 1)

      ctx.toast.show({
        title: ctx.t("promptEnhancer.done"),
        description: ctx.t("promptEnhancer.doneDescription"),
        variant: "success",
        actions: [{ label: ctx.t("promptEnhancer.undo"), run: () => void undo(key) }],
      })
    } catch (error) {
      if (controller.signal.aborted) {
        ctx.toast.show({ title: ctx.t("promptEnhancer.timeout") })
      } else {
        toast(ctx.t("promptEnhancer.failed"), describe(error))
      }
    } finally {
      clearTimeout(timer)
      markBusy(key, false)
    }
  }

  function undo(key: string): boolean {
    const session = ctx.sessions.current()
    const composer = ctx.screen.current()?.composer

    if (!session || !composer || session.key !== key) return false

    const next = undoVersion(key, composer.text(), options.historyLimit)
    if (next === undefined) return false

    composer.setText(next)
    composer.focus()
    setVersion((value) => value + 1)
    return true
  }

  ctx.add(ComposerPill, {
    id: "enhance",
    order: 20,
    show(input) {
      const key = input.session.key
      const text = input.screen.composer.text()
      if (text === "") resetStack(key)

      const pending = busy().has(key)
      return {
        label: pending
          ? ctx.t("promptEnhancer.enhancing")
          : ctx.t("promptEnhancer.enhance"),
        icon: "outline-brain",
        title: ctx.t("promptEnhancer.enhanceTitle", { keys: keys(options.keybind) }),
        ...(pending ? {} : { run: () => void enhance(key) }),
      }
    },
  })

  ctx.add(ComposerPill, {
    id: "undo",
    order: 21,
    show(input) {
      const key = input.session.key
      const text = input.screen.composer.text()
      if (text === "") resetStack(key)

      version()
      if (!canUndo(key, text)) return undefined

      return {
        label: ctx.t("promptEnhancer.undo"),
        icon: "outline-undo",
        title: ctx.t("promptEnhancer.undoTitle", { keys: keys(options.undoKeybind) }),
        run: () => void undo(key),
      }
    },
  })

  ctx.add(Command, (): Command => ({
    id: "enhance",
    title: ctx.t("promptEnhancer.command.enhance"),
    section: "prompt",
    bind: options.keybind,
    editable: true,
    enabled: !!ctx.screen.current()?.composer,
    run: () => {
      const key = ctx.sessions.current()?.key
      if (key) void enhance(key)
    },
  }))

  ctx.add(Command, (): Command => {
    const key = ctx.sessions.current()?.key
    const composer = ctx.screen.current()?.composer
    version()

    return {
      id: "undo",
      title: ctx.t("promptEnhancer.command.undo"),
      section: "prompt",
      bind: options.undoKeybind,
      editable: true,
      enabled: !!key && !!composer && canUndo(key, composer.text()),
      run: () => {
        if (!key) return false
        return undo(key) ? undefined : false
      },
    }
  })

  if (options.debug) {
    console.log("[prompt-enhancer] gui ready", { options })
  }
}

export default Plugin.define({
  ...definition,
  setup,
})
