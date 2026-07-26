# Read-In-VSCode — 实施计划

## 一、Executive Summary

构建一个 VS Code 扩展,把小说逐页推送到状态栏 (Status Bar) 阅读。支持 .md 与 .txt,通过命令面板手动选文件,可记忆每个文件的阅读进度,可设置快捷键和每页字数。

## 二、技术栈

| 选项 | 选择 | 原因 |
|------|------|------|
| 语言 | TypeScript (strict) | VS Code 扩展官方语言 |
| 打包 | esbuild | 比 webpack 快,VS Code 官方推荐用于小扩展 |
| 测试 | vitest | 启动快、API 接近 jest |
| Node | ≥ 18 | VS Code 1.85+ 要求 |
| VS Code | ^1.85.0 (vscode 1.85+ 支持新 status bar API) |

## 三、目录结构

```
read-in-vscode/
├── package.json              # 扩展清单
├── tsconfig.json             # strict, ES2022, moduleResolution: Bundler
├── esbuild.config.mjs        # 打包到 out/extension.js
├── .vscodeignore             # 打包排除
├── .gitignore                # node_modules, out, dist
├── README.md                 # 用户文档
├── LICENSE                   # MIT
├── CHANGELOG.md              # 版本记录
├── src/
│   ├── extension.ts          # activate / deactivate + 命令注册
│   ├── reader.ts             # 阅读状态机(单例): next/prev/jump/stop/restart
│   ├── paginator.ts          # 纯函数: 文本 → 分页 (CJK 友好)
│   ├── fileLoader.ts         # 读 .md / .txt, 处理 BOM 与编码
│   ├── statusBar.ts          # 状态栏 Item 渲染 + 点击交互 + tooltip
│   ├── progress.ts           # memento 持久化: workspaceState[uri] → page
│   └── markdownStripper.ts   # 把 .md 转纯文本 (移除 **, _, #, 链接, 代码块)
└── src/test/
    ├── paginator.test.ts     # 分页边界 / CJK 测试
    ├── fileLoader.test.ts    # 编码 & BOM 测试
    └── markdownStripper.test.ts
```

## 四、配置项 (contributes.configuration)

| Key | Type | Default | 说明 |
|-----|------|---------|------|
| `readInVscode.charsPerPage` | number (1-500) | 30 | 每页多少字。CJK 每字算 1, Latin 单词算 1。 |
| `readInVscode.pageStep` | number (1-50) | 1 | 每按一次 next/prev 跳几页 |
| `readInVscode.stripMarkdown` | boolean | true | .md 文件是否去掉 markdown 语法 |
| `readInVscode.trimWhitespace` | boolean | true | 多余空白/换行合并 |
| `readInVscode.rememberProgress` | boolean | true | 是否记忆每个文件的进度 |
| `readInVscode.fontFamily` | string | "" | 留空用默认,可填 'Menlo, monospace' 等 |

## 五、命令与快捷键 (contributes.commands + contributes.keybindings)

| Command ID | 默认快捷键 | 行为 |
|-----------|----------|------|
| `readInVscode.open` | `ctrl+shift+r o` | 打开文件选择器,开始阅读 |
| `readInVscode.next` | `ctrl+shift+r n` | 下一页 (×pageStep) |
| `readInVscode.prev` | `ctrl+shift+r p` | 上一页 (×pageStep) |
| `readInVscode.nextBig` | `ctrl+shift+r j` | 快进 10 页 |
| `readInVscode.prevBig` | `ctrl+shift+r k` | 快退 10 页 |
| `readInVscode.restart` | `ctrl+shift+r 0` | 回到第一页 |
| `readInVscode.jumpTo` | `ctrl+shift+r g` | 跳转到指定页(输入框) |
| `readInVscode.stop` | `ctrl+shift+r x` | 停止阅读,清空状态栏 |
| `readInVscode.nextPage` | `ctrl+]` | 备用: 下一页 |
| `readInVscode.prevPage` | `ctrl+[` | 备用: 上一页 |
| `readInVscode.open` 状态栏点击 | — | 单击 = 上一页(双击/单击可配置),用 `command` 字段绑 `readInVscode.next` 即可 |

> 注: 用户可在 VS Code 的 `键盘快捷方式` 面板里搜索 `readInVscode.*` 自由重绑。

## 六、状态机 (reader.ts)

```ts
type ReaderState = {
  fileUri: string;          // 唯一 key
  pages: string[];          // 全部分页文本
  currentPage: number;      // 0-indexed
  totalPages: number;       // pages.length
} | null;
```

方法:
- `open(uri: Uri, text: string): void` — 加载文件、分页、恢复到上次位置、渲染。
- `next(): void` — +pageStep, clamp
- `prev(): void` − -pageStep, clamp
- `jumpTo(n: number): void` — 跳页,clamp
- `restart(): void` — 回到 0
- `stop(): void` — 清空状态栏,state = null
- `nextBig()` / `prevBig()` — 大跨步

状态栏显示: `📖 <当前页截断 25 字>  <page>/<total>`。
Tooltip: 显示当前页完整内容 + 当前进度 + 提示"双击=下一页"。

## 七、分页策略 (paginator.ts)

输入: 纯文本 + 期望每页字数。
输出: `string[]`。

**CJK 字符处理**: 每个汉字 / 日韩字符算 1 字, 拉丁词按"空格分隔的 token"算 1 字, 连续的标点归在一起算 1 字(简化版)。用 `\p{Script=Han}/u` 等 Unicode 正则。

**边界选择** (优先级高→低):
1. 句末标点: `。.!?！？` 之后
2. 段落换行: `\n\n`
3. 空格
4. 直接按字数截断

边界超过目标字数 1.2 倍则强制截断(避免超长页)。

## 八、文件加载 (fileLoader.ts)

读取 `vscode.workspace.fs` 拿到 `Uint8Array`, 然后:
1. 检查 BOM: `EF BB BF` → UTF-8, `FF FE` → UTF-16 LE, `FE FF` → UTF-16 BE, 否则按 UTF-8 尝试。
2. UTF-8 解码失败 → 兜底 GB18030 (向上兼容 GBK / GB2312)。
3. 交给 markdownStripper 处理(若是 .md 且 stripMarkdown = true)。

`.md` 后缀判断: `path.endsWith('.md') || endsWith('.markdown')`, 大小写不敏感。

## 九、Markdown 清理 (markdownStripper.ts)

按行处理:
- 跳过 fenced code block ```...```
- 跳过行内代码 `...`
- 去掉标题标记 `#`, `##`, ...
- 把 `[text](url)` → `text`
- 把 `![alt](url)` → `alt`
- 去掉强调 `*`, `_`, `**`, `__`, `~~`
- 列表 `-`, `*`, `+`, `1.` 去掉
- 引用 `> ` 去掉
- 多余空行合并

不依赖第三库, 用简单正则组合。

## 十、进度持久化 (progress.ts)

用 `context.workspaceState` (Memento):
```ts
type ProgressMap = { [fileUri: string]: { page: number, updatedAt: number } };
```

`rememberProgress=false` 时跳过读写。
文件用 URI.toString() 作为 key, `vscode.workspace.asRelativePath` 让同一文件不同机器有相同 key。

## 十一、状态栏 (statusBar.ts)

```ts
const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10000);
item.command = 'readInVscode.next';      // 点击翻页
item.tooltip = '...';                   // 完整当前页 + 控制提示
```

文本: `📖 当前页截断文字…  [N/M]`
当未加载文件时隐藏(`item.hide()`)。

## 十二、构建 & 测试

| 命令 | 作用 |
|------|------|
| `npm install` | 安装依赖 |
| `npm run compile` | `tsc --noEmit && node esbuild.config.mjs` |
| `npm run watch` | 监听模式编译 |
| `npm run test` | vitest run |
| `npm run package` | `vsce package` 打 .vsix |
| `npm run lint` | `tsc --noEmit` 类型检查 |

## 十三、风险与缓解

| 风险 | 影响 | 缓解 |
|------|------|------|
| 状态栏宽度限制, CJK 和 Latin 显示宽度差 | 显示不全或溢出 | 截断 + tooltip 完整内容; 配置项可调 charsPerPage |
| 超大文件(10MB+) | UI 卡顿 | 状态栏更新加 debounce 100ms; 后面可加分块读取 |
| GBK 编码误识别 | 中文乱码 | BOM 优先 + 解码失败兜底 GB18030 |
| Markdown 代码块被误处理 | 显示碎乱 | stripper 按行处理 fenced block |
| chokidar/watcher 等三方库引入 | 增加体积 | 全部用 vscode 内置 API,不引三方 |

## 十四、验收标准

- [ ] `npm install` 无错
- [ ] `npm run compile` 无错且产物 out/extension.js < 200KB
- [ ] `npm run test` 全绿,核心模块覆盖率 ≥ 80%
- [ ] F1 → "Read In VSCode: Open Novel" 可选文件并启动
- [ ] 状态栏出现 `📖 ...`, 单击/快捷键可翻页
- [ ] `readInVscode.charsPerPage` 改值后立即生效
- [ ] 关闭重开 VS Code 后, 打开同一文件自动回到上次页
- [ ] .md 文件正确剥离语法显示
- [ ] .txt GBK 编码不乱码
