# Changelog

所有重要变更都会记录在此文件。 格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/),
本项目遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [0.1.0] - 2026-07-26

### Added

- 初始版本: 状态栏逐页阅读 `.md` / `.markdown` / `.txt` 文件
- 命令:
  - `readInVscode.open` — 打开文件选择器
  - `readInVscode.next` / `readInVscode.prev` — 翻页
  - `readInVscode.nextBig` / `readInVscode.prevBig` — 快进 / 快退 10 页
  - `readInVscode.nextPage` / `readInVscode.prevPage` — 备用翻页快捷键
  - `readInVscode.jumpTo` — 跳转到指定页
  - `readInVscode.restart` — 回到第一页
  - `readInVscode.stop` — 停止阅读
- 阅读进度按文件 URI 持久化, 关闭重开 VS Code 自动恢复
- 支持中英文混排 (CJK 字符每字算 1, Latin 每词算 1)
- 智能分页边界: 优先在 `。！？.!?` 句末 / 段落空行 / 空格处切分
- 单页字数硬上限 = `charsPerPage × 1.2`, 避免超长页
- 编码兼容: 自动识别 UTF-8 BOM / UTF-16 LE/BE BOM, 中文 GB18030 兜底
- 6 个可配置项: `charsPerPage` / `pageStep` / `stripMarkdown` / `trimWhitespace` / `rememberProgress` / `fontFamily`
- vitest 单元测试覆盖 paginator / markdownStripper / fileLoader 三个核心模块

[0.1.0]: https://github.com/<your-account>/read-in-vscode/releases/tag/v0.1.0