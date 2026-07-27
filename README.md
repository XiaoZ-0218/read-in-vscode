# Read In VSCode

> 在 VS Code 状态栏逐页阅读小说 / 长文。Read novels in the VS Code status bar, one page at a time.

**最低要求**: VS Code **1.85+** / Node **18+** · 0 运行时依赖 · 打包后约 76 KB

一个最小、最专注的 VS Code 扩展:把 `.md` / `.txt` 文件按用户定义的"每页字数"切分,从 VS Code **状态栏** 推出当前页。点击状态栏翻页,所有命令都有键盘快捷键。

A focused VS Code extension that streams your `.md` / `.txt` novel into the status bar in pages of N characters. Click the status bar item to flip the page; every command is keyboard-bindable.

---

## ✨ Features

- 📖 **状态栏逐页阅读** — `📖 当前页文字  [3/45]` 直接出现在编辑器底部
- 🖱 **点击翻页** — 状态栏图标 = 下一页
- ⌨️ **完整快捷键** — 9 个命令,全部可重绑
- ⚙️ **每页字数可调** — `1 – 500`, 默认 30 字
- 📚 **格式支持** — `.md` (自动剥语法) / `.markdown` / `.txt` (UTF-8 / UTF-16 / GB18030 编码自动检测)
- 💾 **进度记忆** — 每个文件独立记忆当前页,关闭重开 VS Code 自动续读
- ⏩ **快进/快退** — 按 10 页跳转
- 🎯 **直接跳转** — 命令面板输入页码

---

## 🚀 安装与运行

### 本地开发 (推荐)

```bash
# 1. 克隆
git clone https://github.com/XiaoZ-0218/read-in-vscode
cd read-in-vscode

# 2. 安装依赖
npm install

# 3. 在 VS Code 中打开本项目
code .

# 4. 按 F5 启动调试窗口 (Extension Development Host)
#    在新窗口里: Ctrl+Shift+P → "Read In VSCode: Open Novel"
```

### 打包为 `.vsix`

```bash
npm run package  # → read-in-vscode-0.1.0.vsix
# 在 VS Code 命令面板: Extensions: Install from VSIX...
```

---

## 📖 使用方法

1. 命令面板 (`Ctrl+Shift+P` / `Cmd+Shift+P`)
2. 输入 `Read In VSCode: Open Novel...`
3. 选 `.md` / `.markdown` / `.txt` 文件
4. 状态栏 (编辑器底部左侧) 出现 `📖 ...`
5. **单击** 状态栏 = 下一页
6. **悬停** 状态栏 = 当前页完整内容 + 进度

### 命令与默认快捷键

| 命令 | Win/Linux | macOS | 行为 |
|------|-----------|-------|------|
| `Read In VSCode: Open Novel...` | `Ctrl+Shift+R O` | `Cmd+Shift+R O` | 打开文件选择器,开始阅读 |
| `Read In VSCode: Next Page` | **`Ctrl+]`** | **`Cmd+]`** | 下一页 × `pageStep` |
| `Read In VSCode: Previous Page` | **`Ctrl+[`** | **`Cmd+[`** | 上一页 × `pageStep` |
| `Read In VSCode: Skip Forward 10 Pages` | **`Ctrl+Shift+]`** | **`Cmd+Shift+]`** | +10 页 |
| `Read In VSCode: Skip Back 10 Pages` | **`Ctrl+Shift+[`** | **`Cmd+Shift+[`** | −10 页 |
| `Read In VSCode: Jump To Page...` | `Ctrl+Shift+R G` | `Cmd+Shift+R G` | 弹出输入框跳转 |
| `Read In VSCode: Restart From Beginning` | `Ctrl+Shift+R 0` | `Cmd+Shift+R 0` | 回到第一页 |
| `Read In VSCode: Stop Reading` | `Ctrl+Shift+R X` | `Cmd+Shift+R X` | 停止阅读,清空状态栏 |

> 💡 **想改快捷键?** 按 `Ctrl+K Ctrl+S` 打开键盘快捷键面板 → 搜 `readInVscode` → 双击任意行修改键位 → VS Code 会自动写入你的 `keybindings.json`。无需改任何扩展设置,这是 VS Code 原生的"设置快捷键"入口 🌸

### `Stop` 与进度

> **`Stop Reading` ≠ 重置进度**。
> - `Stop Reading` 只**隐藏状态栏**,**不**擦除已记忆的页码。
> - 下次 `Open Novel` 选择**同一文件**,会自动从上次位置继续。
> - 想真正从第一页开始?请用 `Restart From Beginning`(只跳到第 0 页,页码仍被记住)。
> - 想遗忘这个文件的进度?切换设置 `readInVscode.rememberProgress = false` 即可。

### 在设置中切换"每页字数"

`Ctrl+,` 打开设置 → 搜索 `readInVscode.charsPerPage` → 输入 `5` (极简扫描) 或 `100` (深度阅读)。下次翻页立即生效。

---

## ⚙️ 配置项

所有配置都在 `settings.json`:

```jsonc
{
  "readInVscode.charsPerPage": 30,       // 1-500, 每页字数
  "readInVscode.pageStep": 1,             // 1-50, 每次 next/prev 跳几页
  "readInVscode.stripMarkdown": true,    // .md 文件是否去除 markdown 语法
  "readInVscode.trimWhitespace": true,   // 合并多余空白
  "readInVscode.rememberProgress": true, // 是否按文件记忆进度
  "readInVscode.statusBarPrefix": "📖 "  // 状态栏前缀图标/字符
}
```

**计数规则**:
- CJK (中/日/韩) 字符 — 每个算 1 字
- 拉丁单词 / 数字串 — 每个 token 算 1 字
- 标点、空白 — 整段连贯算 1 token

**分页边界优先级** (优先在不打断阅读的位置切页):
1. 句末标点 `。.!?！？`
2. 段落换行 `\n\n`
3. 空格
4. 强制按 token 截断 (但绝不超过目标的 1.2 倍)

---

## 📂 支持的文件格式

| 后缀 | 处理 |
|------|------|
| `.md` / `.markdown` | 剥离 markdown 语法 (粗体 / 斜体 / 链接 / 标题 / 列表 / 引用等),代码块内原文保留 |
| `.txt` | 原样展示 |

**编码自动检测**:
1. BOM: `EF BB BF` → UTF-8 BOM, `FF FE` → UTF-16 LE, `FE FF` → UTF-16 BE
2. 无 BOM: 尝试 UTF-8 (`fatal` 模式),失败兜底 GB18030 (兼容 GBK / GB2312,无中文乱码)

---

## 💾 进度持久化

- 用 VS Code 的 `workspaceState` 存储
- key 为 `vscode.workspace.asRelativePath(uri)`,工作区内路径稳定
- 关闭 / 重启 VS Code 后再开同一文件,**自动从上次位置继续**
- 设置 `readInVscode.rememberProgress = false` 关闭

---

## 🛠 开发

```bash
npm install            # 安装依赖
npm run compile        # esbuild 打包 + tsc 类型检查
npm run watch          # 监听模式 (开发推荐)
npm run test           # vitest 单元测试 (33 个 case)
npm run lint           # 仅类型检查
npm run package        # 打包 .vsix
```

### 项目结构

```
src/
├── extension.ts          # activate / 命令注册
├── reader.ts             # 状态机 (open/next/prev/jump/...)
├── paginator.ts          # 纯函数: 文本 → 分页 (CJK 友好)
├── markdownStripper.ts   # .md → 纯文本
├── fileLoader.ts         # 读文件 + 编码检测
├── statusBar.ts          # 状态栏 Item 渲染
├── progress.ts           # workspaceState 持久化
└── test/                 # 单元测试
```

### 架构亮点

- **0 第三方依赖** — 只用 VS Code 内置 API,不引三方库 (包体 ~76 KB)
- **纯函数模块** — `paginator.ts` / `markdownStripper.ts` 可独立单元测试
- **CJK 优先** — 通过 Unicode `\p{Script=Han}` 正则精准切分,句末标点优先

---

## ⚠️ 已知限制

| 限制 | 说明 |
|------|------|
| 状态栏宽度 | VS Code 状态栏约可显示 25 个中文字符,完整内容在 **悬停 tooltip** 里 |
| 大文件 (>1 MB) | 加载过程无 loading 提示,后续版本加分块读取 |
| Markdown 嵌套语法 | 仅支持轻量 markdown,HTML 内嵌 / 表格 / 嵌套列表原样保留 |
| 字体宽度 | 等宽字体下中日韩与拉丁宽度有差异,显示略不齐 |

---

## 📜 License

MIT — see [LICENSE](LICENSE).

---

## 🙏 致谢

- VS Code Extension API
- 测试框架: [vitest](https://vitest.dev/)

> 灵感来自在终端里看小说的体验,移植到 VS Code 状态栏 — 让 IDE 多一个"摸鱼"姿势。
