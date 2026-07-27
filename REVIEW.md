# read-in-vscode 项目审查报告

> **目标读者**: 后续接手的 AI agent / PR reviewer
> **报告生成日期**: 2026-07-27
> **项目版本**: v0.1.0 (初始版本)
> **审查范围**: `src/**`、`src/test/**`、`package.json`、构建链、文档

---

## 0. 项目快照

| 项目 | 详情 |
|------|------|
| 类型 | VS Code 扩展 (Node ≥ 18, VS Code ≥ 1.85) |
| 打包工具 | esbuild → `out/extension.js` (CJS) |
| 测试框架 | vitest 1.6 |
| 运行时依赖 | **0** (纯 VS Code 内置 API) |
| 源码规模 | 7 个生产模块, 约 700 行 TS |
| 测试规模 | 6 个文件, 约 70+ 用例 |
| 产物大小 | ~76 KB (含 inline source map 在 dev 模式) |

模块拓扑 (依赖方向单向, 良好):

```text
extension.ts  ──┬──→  reader.ts  ──→  paginator.ts
                │       │             markdownStripper.ts
                │       ├──→  fileLoader.ts  ──→  markdownStripper.ts
                │       │                  └──→  paginator.ts (normalizeWhitespace)
                │       └──→  progress.ts
                └──→  statusBar.ts  ← (reads) reader.ts (type only)
                config.ts (单例配置中心, 6 个设置)
```

---

## 1. 评分总览

| 维度 | 评分 | 一句话评价 |
|------|------|------------|
| 架构 | 5/5 | 单一职责清晰, 纯函数与有副作用模块分离 |
| 健壮性 | 5/5 | NaN/Infinity/损坏存储/并发竞态全面防御 |
| 测试 | 4/5 | 覆盖核心, 但 `as any` 多 + fixture 重复 |
| 安全 | 4/5 | tooltip 注入防护到位, 但无大文件上限 |
| 可维护性 | 4/5 | JSDoc 详尽, 但部分字段未消费 |
| 发布就绪 | 3/5 | `publisher: "local"` + 占位 URL 阻塞 |

**总体**: 可直接用的 v0.1.0。架构无须大改, 修复几个 blocker 即可发布。

---

## 2. 🔴 Blocker (发布前必修)

### B1. `publisher` 占位符阻塞 vsce

**文件**: [package.json:5](package.json#L5)
**问题**: `"publisher": "local"` — vsce 会拒绝以此 publisher 打包。
**修复**:
```jsonc
"publisher": "<your-marketplace-publisher-id>"
```
**或者** 暂时保留 `local` 并在 README 注明"本地开发扩展, 未发布到 Marketplace"。

### B2. README / CHANGELOG 里有占位 URL

| 位置 | 原文 | 建议 |
|------|------|------|
| [README.md:37](README.md#L37) | `git clone <your-repo-url> read-in-vscode` | `git clone https://github.com/XiaoZ-0218/read-in-vscode` |
| [CHANGELOG.md:31](CHANGELOG.md#L31) | `https://github.com/<your-account>/read-in-vscode/releases/tag/v0.1.0` | 替换为实际仓库 |

### B3. tooltip 缺少大文件上限 — 可被 DoS

**文件**: [src/statusBar.ts:75-86](src/statusBar.ts#L75-L86)
**问题**: 当前页**完整内容**无限制塞入 MarkdownString。理论上用户在一个 5MB 的当前页 (如 `charsPerPage=500` × 10k 页合并场景) 会让 VS Code 渲染 Markdown 卡死甚至 OOM。
**风险等级**: 中 (需要 `charsPerPage=500` + 大文件才会触发, 但确实是真实攻击面)
**修复**:
```typescript
// statusBar.ts 顶部新增
const TOOLTIP_MAX_CHARS = 50_000;

// render() 中
const safeContent = current.length > TOOLTIP_MAX_CHARS
  ? current.slice(0, TOOLTIP_MAX_CHARS) + '\n\n…(内容过长已截断)'
  : current;
```
**配套测试** (建议加入 `src/test/statusBar.test.ts`):
```typescript
it('truncates tooltip content over TOOLTIP_MAX_CHARS', () => {
  const huge = 'x'.repeat(60_000);
  sb.render(stateOf(huge), { charsPerPage: 30, statusBarPrefix: '' });
  expect(lastItem!.tooltip!.value).toContain('内容过长已截断');
});
```

---

## 3. 🟡 主要改进项

### M1. 错误路径重复代码 — 抽 helper

**文件**: [src/reader.ts:106-114](src/reader.ts#L106-L114) 和 [src/reader.ts:128-136](src/reader.ts#L128-L136)
**问题**: `loadFile` 失败和 `paginate` 失败的清理逻辑几乎完全相同:
```typescript
if (myGen === this._openGen) {
  this._state = null;
  this._currentUri = null;
  this.fire();
}
```
**修复**:
```typescript
private failOpen(myGen: number): void {
  if (myGen !== this._openGen) return;
  this._state = null;
  this._currentUri = null;
  this.fire();
}

// 调用处
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  void vscode.window.showErrorMessage(`Read-In-VSCode: 加载失败 (${msg})`);
  this.failOpen(myGen);
  return;
}
```

### M2. `ReaderState.openedAt` 与 `encoding` 未消费

**文件**: [src/reader.ts:24-32](src/reader.ts#L24-L32)
**问题**: 字段生成了但 UI 完全不显示。`encoding` 对**确认编码识别**特别有用 (比如 .txt GB18030 用户怀疑乱码时)。
**修复** ([src/statusBar.ts:84](src/statusBar.ts#L84) 附近):
```typescript
const tooltip = new vscode.MarkdownString([
  fence,
  safeContent,
  fence,
  '',
  `${pageNum}/${total} · ${state.fileName} · ${state.encoding}` +
    ` · 单击=下一页 · 命令面板 "Jump To Page..." 跳转`,
].join('\n'));
```

### M3. `paginator.ts` 注释与实现不符 + emoji 处理

**文件**: [src/paginator.ts:55-95](src/paginator.ts#L55-L95)
**问题**:
1. 注释 "其余当作标点 — 连续相同类合并" 实际是 "连续非空白/非 word/非 CJK 合并" (包括 emoji、数学符号、货币)。
2. emoji 宽度类似 CJK, 应单独识别为独立 token 利于精确分页。

**修复建议**:
```typescript
const CJK_RE = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\p{Extended_Pictographic}/u;
// 注释改为 "其余当作标点 — 连续非空白非词字符合并"
```

### M4. `hardLimit` 中 `Math.max` 是死代码

**文件**: [src/paginator.ts:144](src/paginator.ts#L144)
```typescript
const hardLimit = Math.max(charsPerPage, Math.ceil(charsPerPage * 1.2));
//                          ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
//                          charsPerPage * 1.2 ≥ charsPerPage 永远成立
```
**修复**:
```typescript
const hardLimit = Math.ceil(charsPerPage * 1.2);
```

### M5. README 缺少 "stop vs restart" 语义说明

**文件**: [README.md](README.md) 命令表
**问题**: 用户大概率会以为 `stop` 抹掉阅读进度, 但当前实现是 `stop` 只隐藏状态栏、保留持久化页码。
**修复**: 在命令表后加一段:
> **stop 与进度**: `Stop Reading` 只隐藏状态栏, 不擦除已记忆的页码; 下次 `Open Novel` 同一文件会自动续读。要"重置进度"请用 `Restart From Beginning`。

### M6. 编码兜底对小语种不安全

**文件**: [src/fileLoader.ts:74-83](src/fileLoader.ts#L74-L83)
**问题**: 无 BOM 时只尝试 UTF-8 → GB18030。日文 Shift-JIS / 韩文 EUC-KR 会被错认为 GB18030 → 乱码。
**两条出路**:
- **轻量方案 (推荐)**: 在 tooltip 里暴露 `encoding` 字段 (见 M2), 让用户立即发现误判。
- **完整方案**: 引入 `jschardet` (破例 +1 依赖, 约 +50 KB)。

### M7. `extension.ts` 完全没有测试覆盖

**问题**: 命令注册 + 配置变更联动全靠人审。建议加 1 个 smoke test 验证:
- 9 个命令注册项都能 invoke (mock `vscode.commands.registerCommand`)
- `onDidChangeConfiguration` 在 `readInVscode.charsPerPage` 变化时确实触发 `statusBar.render`

---

## 4. 🟢 锦上添花

### L1. `vitest.config.ts` 的 `globals: true` 与测试 imports 冲突

**文件**: [vitest.config.ts:6](vitest.config.ts#L6) 与 [src/test/reader.test.ts:18](src/test/reader.test.ts#L18)
```typescript
// vitest.config.ts
test: { globals: true }   // ← 开启全局

// 但所有测试都显式 import 了 vi/describe/it
import { vi, describe, it, expect, beforeEach } from 'vitest';
```
**修复**: 选一条路走 — 推荐**关闭 globals** (更显式):
```typescript
test: { include: ['src/test/**/*.test.ts'] }
```

### L2. 测试 fixture 重复创建

**文件**: [src/test/reader.test.ts:113-122](src/test/reader.test.ts#L113-L122)
**问题**: 5+ 个 `loadedReader()` 各自 `Array.from({ length: 3000 }, () => 'x').join(' ')`, 浪费。
**修复**: 用 `beforeAll`:
```typescript
let longText: string;
beforeAll(() => {
  longText = Array.from({ length: 3000 }, () => 'x').join(' ');
});
```

### L3. 测试中 `as any` 偏多

**示例**: [src/test/reader.test.ts:139](src/test/reader.test.ts#L139)
```typescript
expect((reader.state as any).filePath).toBe('/new.txt');
```
**修复方向**:
- 生产断言: `expect(reader.state?.filePath).toBe('/new.txt')`
- mock 调用: `vi.mocked(loadFileMock)(...)`

### L4. `ProgressStore.readMap()` 每次 set 都重新校验

**文件**: [src/progress.ts:111-119](src/progress.ts#L111-L119)
**问题**: 1000+ 文件后每次翻页都遍历+校验全部条目。
**修复** (可选, 低优先):
```typescript
private cachedMap: ProgressMap | null = null;
private readMap(): ProgressMap {
  if (this.cachedMap) return this.cachedMap;
  // ... 现有校验 ...
  this.cachedMap = out;
  return out;
}
// set() 末尾
this.cachedMap = map;
```

### L5. 缺少 ESLint / Prettier

8 个 TS 文件靠肉眼审风格。建议最小化配置:
```bash
npm i -D @typescript-eslint/parser @typescript-eslint/eslint-plugin eslint
```
最小 `.eslintrc.json`:
```json
{
  "parser": "@typescript-eslint/parser",
  "plugins": ["@typescript-eslint"],
  "rules": {
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/no-unused-vars": "warn",
    "prefer-const": "error"
  }
}
```
特别值得开的是 `no-floating-promises` — 可发现 [src/reader.ts:75-79](src/reader.ts#L75-L79) 那样的 `.catch(...)` 静默吞错之外的悬挂 Promise。

### L6. `LICENSE` 文件检查

**文件**: [LICENSE](LICENSE) (未读取)
**建议**: 确认是 MIT + 署名正确 (`Copyright (c) 2026 XiaoZ-0218`)。

### L7. `engines.vscode` 与 `package.json` 的一致性

**检查项**: `@types/vscode` 版本 (`^1.85.0`) 与 `engines.vscode` (`^1.85.0`) 一致 ✅。但 README 没说明"VS Code 1.85 是最低要求"。建议在 README 加一行 "**最低要求**: VS Code 1.85+ / Node 18+"。

---

## 5. 不动的部分 (不建议改)

| 模块 | 为什么好 |
|------|---------|
| `_openGen` 自增 ID ([src/reader.ts:34](src/reader.ts#L34)) | 经典的小而美的并发取消 |
| `ProgressStore.writeChain` ([src/progress.ts:78](src/progress.ts#L78)) | 写链模式简洁正确 |
| `fenceFor()` 动态 fence ([src/statusBar.ts:24](src/statusBar.ts#L24)) | 安全设计, 已固化测试 |
| `KNOWN LIMITATION` 测试 ([src/test/markdownStripper.test.ts:142](src/test/markdownStripper.test.ts#L142)) | 防止好心办坏事 |
| "0 运行时依赖" 原则 | 攻击面/体积最小, 建议保留 |

---

## 6. 建议的处理顺序

| 顺序 | 改动 | 估时 | 风险 |
|------|------|------|------|
| 1 | B1+B2 (publisher + 占位 URL) | 5 min | 无 |
| 2 | B3 (tooltip 大小上限 + 测试) | 15 min | 低 |
| 3 | M2 (tooltip 暴露 encoding/fileName) | 10 min | 低 |
| 4 | M1 (抽 failOpen helper) | 5 min | 低 |
| 5 | M5 (README 补 stop 语义) | 5 min | 无 |
| 6 | M4 (删 dead code) | 1 min | 无 |
| 7 | M3 (paginator emoji) | 15 min | 中 (需加测试) |
| 8 | L1+L2+L3 (测试清理) | 30 min | 低 |
| 9 | L5 (ESLint) | 30 min | 低 |
| 10 | M6/M7 (按需) | — | — |

**总估时 (前 7 项)**: ~1 小时即可让 v0.1.0 达到可发布状态。

---

## 7. 给后续 agent 的关键提示

1. **不要破坏**:
   - `_openGen` 模式 (并发取消)
   - `ProgressStore.writeChain` (写串行化)
   - `fenceFor()` + tooltip 不 `isTrusted` 的双重安全
   - 测试中的 `KNOWN LIMITATION` 用例 — 它们是契约, 不是 bug

2. **改 `reader.ts` 错误处理时**: 必须用 `failOpen(myGen)` helper (M1 之后), 不要直接复制粘贴清理代码。

3. **加新配置项**: 必须**同时**改 3 处 — `package.json` (默认/范围)、`config.ts` (`CONFIG_KEYS` + `ReadConfig`)。`extension.ts` 的 `onDidChangeConfiguration` 已通过 `CONFIG_KEYS.some` 自动覆盖, **无需手动改第 3 处** ✅

4. **加新命令**: 必须**同时**改 3 处 — `package.json` (`commands` + `keybindings` + `activationEvents`)、`extension.ts` (`registerCommand`)、README 命令表。

5. **改 paginator 边界规则**: 必须同步更新:
   - `paginator.ts` 注释 (边界优先级 1-2-3-4)
   - README 的 "分页边界优先级" 段
   - `PLAN.md` 第七节
   - 对应 `paginator.test.ts` 用例

6. **改持久化 key 策略** (`progress.ts`): 注意 `keyFor()` 有兜底逻辑, 别破坏 "workspace 外用 `uri.toString()`" 这条 — 否则用户用 `File → Open File` (非工作区) 打开的文件会丢进度。

7. **改 MarkdownString 使用方式**: 永远**不要**设置 `isTrusted = true`。文件内容是用户控制的, 信任会让恶意 .md 注入 `command:` 链接到状态栏 tooltip。

---

## 8. 验证清单 (PR merge 前自查)

- [ ] `npm run compile` 退出码 0, 无 type error
- [ ] `npm run test` 全绿 (当前 70+ 用例)
- [ ] `npm run package` 能成功生成 `.vsix` (前提: publisher 已修)
- [ ] F5 启动 Extension Development Host 后:
  - [ ] `Ctrl+Shift+P` → `Read In VSCode: Open Novel...` 能选文件
  - [ ] 状态栏出现 `📖 ...`, 单击能翻页
  - [ ] `Ctrl+Shift+R G` 输入页码能跳
  - [ ] 关闭并重开同一文件能续读
- [ ] GB18030 测试 .txt 不乱码
- [ ] `.md` 文件 `**bold**` 不出现在状态栏

---

**报告完毕**。如需针对某条建议展开讨论, 请指定编号。