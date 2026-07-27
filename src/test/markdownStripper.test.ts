/**
 * markdownStripper.test.ts — markdown 清理单元测试
 *
 * 覆盖规则(与 PLAN §九 对齐):
 *  - 标题 #, ##, ### ...
 *  - 强调 *, _, **, __, ~~
 *  - 链接 [text](url) 与图片 ![alt](url)
 *  - 行内代码 `code`
 *  - 整段 fenced code block 跳过处理(内容原样保留)
 *  - 列表前缀 - item / * item / + item / 1. item
 *  - 多余空行合并
 */

import { describe, it, expect } from 'vitest';
import { stripMarkdown } from '../markdownStripper';

describe('stripMarkdown()', () => {
  it('strips heading markers but keeps the text', () => {
    expect(stripMarkdown('# 标题').trim()).toBe('标题');
    expect(stripMarkdown('### 子标题').trim()).toBe('子标题');
    expect(stripMarkdown('###### 六级').trim()).toBe('六级');
  });

  it('strips bold (**) markers', () => {
    expect(stripMarkdown('**bold**').trim()).toBe('bold');
    expect(stripMarkdown('__also bold__').trim()).toBe('also bold');
  });

  it('converts [text](url) links to text only', () => {
    expect(stripMarkdown('[点击这里](https://example.com)').trim()).toBe('点击这里');
    expect(stripMarkdown('Visit [our site](https://x.com) now').trim()).toBe('Visit our site now');
  });

  it('converts ![alt](url) images to alt text only', () => {
    expect(stripMarkdown('![一只猫](cat.png)').trim()).toBe('一只猫');
    expect(stripMarkdown('![logo](logo.svg "Logo")').trim()).toBe('logo');
  });

  it('strips inline code backticks but keeps the content', () => {
    expect(stripMarkdown('`inline code`').trim()).toBe('inline code');
    expect(stripMarkdown('Use `npm install` here').trim()).toBe('Use npm install here');
  });

  it('keeps fenced code blocks intact (skip processing inside)', () => {
    const md = '前面文字\n```js\nconst x = **not bold** # not heading\nconsole.log("hello");\n```\n后面文字';
    const out = stripMarkdown(md);
    // 代码块内的 # 与 ** 都不应被剥除
    expect(out).toContain('**not bold**');
    expect(out).toContain('# not heading');
    expect(out).toContain('console.log("hello");');
    // 代码块外正常清理
    expect(out).toContain('前面文字');
    expect(out).toContain('后面文字');
  });

  it('removes list prefixes (-, *, +, 1.)', () => {
    expect(stripMarkdown('- item').trim()).toBe('item');
    expect(stripMarkdown('* star item').trim()).toBe('star item');
    expect(stripMarkdown('+ plus item').trim()).toBe('plus item');
    expect(stripMarkdown('1. ordered item').trim()).toBe('ordered item');
    expect(stripMarkdown('42. multi').trim()).toBe('multi');
  });

  it('collapses multiple consecutive blank lines into one', () => {
    const md = '第一段\n\n\n\n第二段\n\n\n\n\n第三段';
    const out = stripMarkdown(md);
    expect(out).not.toMatch(/\n\n\n/);
    // 三段都还在
    expect(out).toContain('第一段');
    expect(out).toContain('第二段');
    expect(out).toContain('第三段');
  });

  it('removes italics markers', () => {
    expect(stripMarkdown('*italic*').trim()).toBe('italic');
    expect(stripMarkdown('_also italic_').trim()).toBe('also italic');
  });

  it('removes strikethrough markers', () => {
    expect(stripMarkdown('~~deleted~~').trim()).toBe('deleted');
  });

  it('handles a mixed realistic document end-to-end', () => {
    const md = [
      '# 小说标题',
      '',
      '这是 **粗体**, 这是 *斜体*, 这是 ~~删除~~.',
      '',
      '- 列表项一',
      '- 列表项二 含 `code`',
      '',
      '> 引用块',
      '',
      '外链: [起点](https://qidian.com)',
      '',
      '```',
      'code block preserved # ## **not**',
      '```',
      '',
      '![插图描述](img.png)',
    ].join('\n');

    const out = stripMarkdown(md);
    expect(out).toContain('小说标题');
    expect(out).toContain('粗体');
    expect(out).toContain('斜体');
    expect(out).toContain('删除');
    expect(out).toContain('列表项一');
    expect(out).toContain('列表项二 含 code');
    expect(out).toContain('起点');
    expect(out).toContain('插图描述');
    // fenced code 内部 # ** 应保留
    expect(out).toContain('**not**');
    // 多个空行被合并
    expect(out).not.toMatch(/\n\n\n/);
  });

  it('treats an unclosed fence as code for the rest of the document', () => {
    // Document opens with ``` but never closes. Everything after is preserved.
    const md = 'head\n```js\ncode * not bold\nmore';
    const out = stripMarkdown(md);
    // The asterisks inside the open fence must NOT be stripped.
    expect(out).toContain('* not bold');
    // Fenced `code` survives as-is; only `head` (which is before the fence)
    // is stripped of any formatting.
    expect(out).not.toContain('```');
    expect(out).toContain('head');
    expect(out).toContain('code * not bold');
  });

  it('KNOWN LIMITATION — image with title is consumed up to the first `)`', () => {
    // The current image regex `!\[[^\]]*\]\([^)]*\)` matches the URL up to
    // the first `)`. For `![alt](cat.png "cutie")` the whole URL gets eaten
    // because there's no `)` inside the URL until the title's closing quote
    // — and the regex doesn't try to preserve the title. The output is just
    // the alt text.
    const out = stripMarkdown('![alt](cat.png "cutie")');
    expect(out).toBe('alt');
  });

  it('KNOWN LIMITATION — reference-style links are not handled', () => {
    const out = stripMarkdown('[click][ref]\n\n[ref]: https://example.com');
    // Brackets survive unchanged.
    expect(out).toContain('[click][ref]');
  });
});