import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/service"
import { writeFileSync } from "node:fs"
import { Enhancer } from "./src/rpc.ts"

// usage: node test-rpc.mjs [sessionID] [prompt]
const [sessionID, prompt] = process.argv.slice(2)

const endpoint = await Service.discover()
if (!endpoint) throw new Error("no running OpenCode service")

const client = OpenCode.make({
  baseUrl: endpoint.url,
  headers: Service.headers(endpoint),
})

const started = Date.now()
const result = await client.rpc(Enhancer).enhance({
  text: prompt ?? "帮我写一个登录页面，支持邮箱和密码，错误提示要清楚",
  locale: "zh-CN",
  ...(sessionID ? { sessionID } : {}),
})

writeFileSync(new URL("./test-out.md", import.meta.url), result.text, "utf8")

console.log("session", sessionID ?? "(none)")
console.log("elapsed_ms", Date.now() - started)
console.log("---")
console.log(result.text)
