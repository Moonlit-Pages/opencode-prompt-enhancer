import { Plugin } from "@opencode/plugin"
import { readOptions, type ModelRef } from "./options"
import { buildMetaPrompt, cleanOutput } from "./prompt"
import { readConversation } from "./context"
import { Enhancer } from "./rpc"

interface EnhancePayload {
  text: string
  model?: ModelRef
  previous?: string
  locale?: string
  sessionID?: string
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>
    if (typeof value.message === "string") return value.message
    if (typeof value.reason === "string") return value.reason
    if (typeof value.type === "string") return value.type
  }
  return String(error)
}

/** Only retries the fallback model for model-capability failures, not auth or network errors. */
function looksUnsupported(error: unknown): boolean {
  return /unsupported|not support|does not support|no such model|invalid model|422/i.test(
    describe(error),
  )
}

export default Plugin.define({
  id: "prompt-enhancer",
  async setup(ctx) {
    const options = readOptions(ctx.options)
    const log = (message: string, extra?: unknown) => {
      if (!options.debug) return
      console.log(`[prompt-enhancer] ${message}`, extra ?? "")
    }

    const registration = await ctx.rpc.register(Enhancer, {
      enhance: async (raw, context) => {
        const input = raw as EnhancePayload
        const text = typeof input.text === "string" ? input.text.trim() : ""

        if (!text) {
          return context.error("empty", "Prompt is empty", {})
        }
        if (text.length > options.maxInputChars) {
          return context.error("unavailable", "Prompt is too long", {
            reason: `Prompt is longer than ${options.maxInputChars} characters`,
          })
        }

        const primary = input.model ?? options.model ?? undefined
        // The draft is not a message yet, so the session itself holds what the user refers to.
        const conversation = await readConversation({
          sessionID: input.sessionID,
          limit: options.contextMessages,
          maxChars: options.contextChars,
          load: (sessionID) => ctx.session.context({ sessionID }),
          log,
        })
        const prompt = buildMetaPrompt(text, { ...input, context: conversation }, options)

        const run = async (model: ModelRef | undefined) => {
          const started = Date.now()
          const result = await ctx.experimental.generate.text(
            { model, prompt },
            { signal: context.signal },
          )
          log("generated", {
            model: model ? `${model.providerID}/${model.id}` : "default",
            ms: Date.now() - started,
            chars: result.text.length,
          })
          return result.text
        }

        let output = ""
        try {
          output = await run(primary)
        } catch (error) {
          if (
            options.fallbackModel &&
            looksUnsupported(error) &&
            !context.signal.aborted
          ) {
            log("primary model failed, retrying fallback", describe(error))
            try {
              output = await run(options.fallbackModel)
            } catch (fallbackError) {
              return context.error("unavailable", describe(fallbackError), {
                reason: describe(fallbackError),
              })
            }
          } else {
            return context.error("unavailable", describe(error), {
              reason: describe(error),
            })
          }
        }

        const cleaned = cleanOutput(output)
        if (!cleaned) {
          return context.error("unavailable", "Model returned no text", {
            reason: "empty completion",
          })
        }

        return { text: cleaned }
      },
    })

    return () => {
      void registration.dispose()
    }
  },
})
