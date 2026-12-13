# opencode-prompt-enhancer

[English](README.md) | 简体中文

一个 OpenCode 桌面端插件，在输入框上方增加 **增强** / **撤销** 两个胶囊按钮。

- **增强** 读取当前提示词，交给本次会话选中的模型改写成结构化提示词（目标、背景、要求、
  输出格式、约束、验收标准），并写回输入框供继续编辑。
- **撤销** 按会话回退版本。每次增强/撤销前都会先记录手动修改，不会丢内容。
- 再次点击 **增强** 会对当前（可能已编辑）的版本继续优化。

胶囊使用的是官方 `ComposerPill` 扩展点，位于输入框上方那一行，和后台任务、待办胶囊并列。

需要支持插件 API 2.5.1 的 OpenCode 桌面端（`@opencode/plugin`）。

## 目录结构

```
src/
├─ index.ts          服务端：RPC 注册 + 模型调用
├─ rpc.ts            服务端与 GUI 共用的 RPC 契约
├─ prompt.ts         元提示词、输出清洗、语言判断
├─ context.ts        读取会话历史并为元提示词格式化
├─ options.ts        选项解析与默认值
├─ gui.tsx           ./gui-experimental 入口：胶囊、命令、动作
└─ gui/history.ts    每个会话的版本栈
tests/
└─ context.test.mjs  上下文、提示词与标识符保留的测试
```

## 构建

```bash
npm install
npm run build          # 生成 dist/gui-experimental.cjs
npm run dev            # 监听变更自动重建
npm test               # node --test，无需启动应用
npx tsc --noEmit       # 类型检查
```

## 安装

```bash
git clone https://github.com/Moonlit-Pages/opencode-prompt-enhancer.git
cd opencode-prompt-enhancer
npm install
npm run build          # 生成 dist/gui-experimental.cjs
```

然后在 OpenCode 配置里注册这个目录（全局 `~/.config/opencode/opencode.jsonc`，或项目内的
`opencode.jsonc`）：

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

路径必须是绝对路径并指向目录。Windows 上使用正斜杠，例如
`C:/tools/opencode-prompt-enhancer`。

配置变更与 `vite build --watch` 都会热重载插件。桌面端只读 `opencode.json(c)`，
`cli.json` 仅用于终端界面。

## 选项

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `model` | `null` | 固定用于增强的模型 `{ providerID, id, variant? }`；null 表示用输入框当前模型 |
| `fallbackModel` | `null` | 所选模型无法做纯文本生成时，重试一次的备用模型 |
| `sections` | 目标 / 背景与假设 / 要求 / 输出格式 / 约束 / 验收标准 | 改写后的提示词使用的小节标题；英文界面下默认使用对应英文标题 |
| `minWords` / `maxWords` | `150` / `600` | 写入元提示词的长度指引 |
| `maxInputChars` | `12000` | 超过该长度的输入直接拒绝，不调用模型 |
| `timeoutMs` | `45000` | 中止 RPC 并提示超时 |
| `historyLimit` | `20` | 每个会话保留的版本数 |
| `contextMessages` | `12` | 每次增强读取的历史消息条数；`0` 关闭历史读取 |
| `contextChars` | `8000` | 保留的会话字符数；`0` 关闭历史读取 |
| `keybind` | `mod+alt+e` | 增强快捷键，可在「设置 > 快捷键」中修改 |
| `undoKeybind` | `mod+alt+z` | 撤销快捷键 |
| `debug` | `false` | 把生成耗时与形状打到服务端日志 |

## 会话上下文

像「请执行 P1」这样的提示词，离开前面的对话就没有意义。每次增强时，服务端会读取本次会话
自身的上下文（`ctx.session.context({ sessionID })`，也就是模型自己会看到的消息），在
`contextChars` 预算内保留最新的 `contextMessages` 条用户/助手文本，并以 `<conversation>`
块放在 `<original>` 之前传给模型。

元提示词随后要求模型：

- 解析「它 / 这个 / 上面那个 / 刚才的方案」等指代，以及 `P0`、`P1`、`步骤 2`、`方案 B`
  等标识符。
- 原样保留每个标识符：不重编号、不改名、不重排、不丢弃。
- 若标识符在前文已有定义，保留标识符并在首次出现处补上含义，例如
  `执行 P1（P1 = 把旧接口迁移到 v2）`。
- 尊重进度：对话中已完成的事情不要再提。
- 指代仍不明确时，原样保留并列入「假设」，不要编造含义。

只保留文本：工具调用、推理、shell 输出和系统/合成消息都会被丢弃；单条超长消息从前面截断，
保留结尾（结论和标识符通常在那里）。如果会话读不到——远端服务器、会话已删除、宿主版本较旧
——增强仍会照常执行，只是没有对话块，并在开启 `debug` 时记录 `context unavailable`。

## 版本如何工作

每个会话（`session.key`）有一份 `original` / `manual` / `enhanced` 版本栈。

- 增强或撤销前，当前输入框文本与栈游标不一致时，先记为一条 `manual`。
- 增强追加模型结果并移动游标。
- 撤销回退游标，并把该版本写回输入框。
- 清空输入框（例如发送后）会重置该会话的栈。
- 版本栈保存在窗口内存中；重载窗口会丢失，输入框草稿不受影响。

## 冒烟测试

不启动界面也能调用 RPC：

```bash
node test-rpc.mjs                       # 不带会话：无对话块
node test-rpc.mjs <sessionID> "请执行P1"  # 读取该会话更早的轮次
```

脚本会自己发现运行中的服务，调用 `prompt-enhancer.enhance`，打印结果并写入
`test-out.md`。除非请求里指定模型，否则使用服务端默认模型。

## 测试

```bash
npm test
```

覆盖：轮次提取（只取用户/助手文本、取最新轮次、单轮截断）、预算限制、会话读不到时的优雅
降级，以及「请执行P1」中的 `P1` 被原样保留、同时定义它的对话被传给模型。

## 已知限制

- `experimental.generate.text` 无状态且非流式，点击后要等完整回复。
- API 没有 `temperature`、`max_tokens`、`system` 参数，长度只能靠提示词约束。
- 除了中止 HTTP 请求，服务端无法取消上游模型调用。
- `setText` 之后内联 `@file` 可能变成纯文本；已附带的文件 chip 会保留。
- 历史只在窗口进程内，不持久化。
- 胶囊行只存在于真实会话页。「新建会话」是纯草稿路由（没有 `MountedSession`、
  `SessionScreen` 和胶囊栏），无法显示 `ComposerPill`，插件也没有读写草稿文本的 API。
  先发出第一条消息建立会话，胶囊就会出现在该会话页面上。
- RPC 运行在插件所在的服务端。从远端服务器打开的会话可能在那里读不到，此时增强不带对话
  上下文。

## 许可证

MIT，见 [LICENSE](LICENSE)。
