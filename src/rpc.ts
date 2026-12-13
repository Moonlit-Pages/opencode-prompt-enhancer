import { Rpc } from "@opencode/plugin/rpc"

export const Enhancer = Rpc.define({
  id: "prompt-enhancer",
  methods: {
    enhance: {
      input: {
        type: "object",
        properties: {
          text: { type: "string", minLength: 1, maxLength: 200000 },
          model: {
            type: "object",
            properties: {
              providerID: { type: "string", minLength: 1 },
              id: { type: "string", minLength: 1 },
              variant: { type: "string" },
            },
            required: ["providerID", "id"],
            additionalProperties: false,
          },
          previous: { type: "string" },
          locale: { type: "string" },
          // The session whose earlier messages resolve references such as P1.
          sessionID: { type: "string", minLength: 1 },
        },
        required: ["text"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
        additionalProperties: false,
      },
      errors: {
        empty: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
        unavailable: {
          type: "object",
          properties: { reason: { type: "string" } },
          required: ["reason"],
          additionalProperties: false,
        },
      },
    },
  },
  events: {},
})
