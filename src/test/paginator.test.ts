/**
 * paginator.test.ts — 分页核心测试
 *
 * 通过 vitest 验证 paginate() 在以下场景下的行为:
 *  - 空文本边界
 *  - 纯 ASCII 短文本按字数切分
 *  - 中英混合 + CJK 字符优先在句末标点处换页
 *  - 段落空行作为硬边界
 *  - 尾部空白裁剪 (trimWhitespace)
 *  - 单页 token 数不超过 charsPerPage * 1.2 上限
 */

import { describe, it, expect } from 'vitest';
import { paginate, countTokens } from '../paginator';

/** 把每页拆成 token 列表, 用于校验「每页字数 / 上限」约束 */
function tokensOf(page: string): string[] {
  return page.split(/\s+/).filter(Boolean);
}

describe('paginate()', () => {
  it('empty string returns [""]', () => {
    const pages = paginate('', 10, { trimWhitespace: true });
    expect(pages).toEqual(['']);
  });

  it('whitespace-only string also yields a single empty page', () => {
    const pages = paginate('   \n\n   ', 10, { trimWhitespace: true });
    expect(pages.length).toBe(1);
    expect(pages[0].trim()).toBe('');
  });

  it('paginates a small ASCII string and last page may be shorter', () => {
    const text = 'Hello world this is a test';
    const pages = paginate(text, 10);

    // 长度大于 1, 且每页单词数 <= 10 (允许最后一页不足)
    expect(pages.length).toBeGreaterThan(1);
    for (let i = 0; i < pages.length - 1; i++) {
      expect(tokensOf(pages[i]).length).toBeLessThanOrEqual(10);
    }
    // 拼接后内容应保留(允许空白差异)
    const joined = pages.join(' ');
    expect(joined.replace(/\s+/g, ' ').trim()).toBe(text);
  });

  it('splits >=90 Chinese characters into >=5 pages with a soft cap of 1.2x charsPerPage (token-based)', () => {
    // 《千字文》片段, 92 字
    const text = '天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏' +
      '闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈' +
      '剑号巨阙珠称夜光果珍李柰菜重芥姜海咸河淡鳞潜羽翔' +
      '龙师火帝鸟官人皇始制文字乃服衣裳推位让国';

    const charsPerPage = 20;
    const pages = paginate(text, charsPerPage);

    expect(pages.length).toBeGreaterThanOrEqual(5);
    // 上限按 token 计: charsPerPage * 1.2 (汉字每字算 1 token)
    for (const page of pages) {
      expect(countTokens(page)).toBeLessThanOrEqual(Math.ceil(charsPerPage * 1.2));
    }
    // 拼接应能还原全部字符 (忽略空白差异)
    const joined = pages.join('');
    expect(joined.replace(/\s+/g, '')).toBe(text);
  });

  it('prefers 。over character-count boundary in Chinese text', () => {
    const text = '春眠不觉晓，处处闻啼鸟。夜来风雨声，花落知多少。这是另一段。';
    const pages = paginate(text, 10);
    expect(pages.length).toBeGreaterThan(1);
    // 多数分页都应在句末标点处结束
    const endsWithPunct = pages.filter(p => /[。！？.!?]$/.test(p.trim())).length;
    expect(endsWithPunct).toBeGreaterThanOrEqual(Math.floor(pages.length / 2));
  });

  it('paragraph break (\\n\\n) is treated as a hard boundary', () => {
    // 每个段落之间有 \n\n; charsPerPage=2 时每个段落独占一页
    // 段尾的 \n\n 归到当前页, 形成 ["a\n\n","b\n\n","c"]
    const text = 'a\n\nb\n\nc';
    const pages = paginate(text, 2);

    expect(pages.length).toBe(3);
    expect(pages[0]).toBe('a\n\n');
    expect(pages[1]).toBe('b\n\n');
    expect(pages[2]).toBe('c');
  });

  it('trims trailing whitespace when trimWhitespace=true', () => {
    const text = 'hello world   \n\n\n   foo bar baz';
    const pages = paginate(text, 5, { trimWhitespace: true });
    for (const p of pages) {
      expect(p).toBe(p.trim());
    }
    // 拼接还原时, 残留空白应大幅缩减
    const joined = pages.join('\n\n');
    expect(joined.includes('\n\n\n')).toBe(false);
  });

  it('does NOT trim when trimWhitespace=false', () => {
    const text = 'alpha   \n\nbeta';
    const pages = paginate(text, 2, { trimWhitespace: false });
    // trimWhitespace=false 时 normalizeWhitespace 不调用, 原始空白全部保留
    const joined = pages.join(' ');
    expect(joined.replace(/\n\n/g, '').includes('   ')).toBe(true);
  });

  it('enforces the 1.2x upper bound even when no good boundary is found', () => {
    // 一长串连续无标点中文, 强制每页必须 <= 1.2x 截断
    const text = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十';
    const charsPerPage = 10;
    const pages = paginate(text, charsPerPage);
    for (const p of pages) {
      expect(p.length).toBeLessThanOrEqual(Math.ceil(charsPerPage * 1.2));
    }
  });

  it('handle mixed CJK + Latin text without losing characters', () => {
    const text = 'Hello 你好 World 世界 这是一个测试 mixed text 完结';
    const pages = paginate(text, 8);
    expect(pages.length).toBeGreaterThan(1);
    // 上限按 token 计: 8 * 1.2 = 10 tokens
    for (const p of pages) {
      expect(countTokens(p)).toBeLessThanOrEqual(Math.ceil(8 * 1.2));
    }
    // 还原(去空白)应等于原文去空白
    const joined = pages.join(' ').replace(/\s+/g, '');
    const original = text.replace(/\s+/g, '');
    expect(joined).toBe(original);
  });
});

describe('paginate() validation', () => {
  it('throws on NaN charsPerPage', () => {
    expect(() => paginate('abc', Number.NaN)).toThrow(/finite positive/);
  });
  it('throws on Infinity charsPerPage', () => {
    expect(() => paginate('abc', Number.POSITIVE_INFINITY)).toThrow();
  });
  it('throws on charsPerPage=0', () => {
    expect(() => paginate('abc', 0)).toThrow();
  });
  it('throws on negative charsPerPage', () => {
    expect(() => paginate('abc', -5)).toThrow();
  });
});

describe('countTokens()', () => {
  it('returns 0 for an empty string', () => {
    expect(countTokens('')).toBe(0);
  });
  it('returns 0 for a whitespace-only string', () => {
    expect(countTokens('   \n\n   ')).toBe(0);
  });
  it('counts CJK characters individually', () => {
    expect(countTokens('你好世界')).toBe(4);
  });
  it('counts Latin words as single tokens (whitespace counts separately)', () => {
    // tokenize() emits one token per whitespace run in addition to one per
    // word, so "hello world foo" produces 5 tokens: hello, SP, world, SP, foo.
    // This is fine for the paginator because whitespace runs are break tokens
    // (preferred cut points). Pin the behavior.
    expect(countTokens('hello world foo')).toBe(5);
    expect(countTokens('hello world')).toBe(3);
  });
  it('counts emoji as individual tokens (like CJK)', () => {
    // Each emoji is one Extended_Pictographic code point, like a CJK char.
    expect(countTokens('🌍🌎🌏')).toBe(3);
  });
  it('handles mixed CJK + emoji + Latin correctly', () => {
    // 你(1) + 好(1) + 🌍(1) + SP(1) + world(1) = 5 tokens
    expect(countTokens('你好🌍 world')).toBe(5);
  });
});

describe('paginate() with emoji (M3)', () => {
  it('paginates emoji content without losing characters', () => {
    const text = '🌍🌎🌏🌟🌠🌌🌑🌒🌓🌔🌕';
    const pages = paginate(text, 3);
    // 10 emoji => 10 tokens; charsPerPage=3 -> >=3 pages. Give headroom so
    // boundary-trimming at the end doesn't drop pages.
    expect(pages.length).toBeGreaterThanOrEqual(3);
    const joined = pages.join('');
    expect(joined.replace(/\s+/g, '')).toBe(text);
  });
  it('does not group emoji into a single punctuation token', () => {
    // Before M3, emoji fell through to the "punctuation" branch and grouped
    // arbitrarily. Now each emoji is its own token (CJK-like). Verify by
    // checking that paginate splits a row of emoji into multiple pages at
    // charsPerPage=2.
    const text = '🌍🌎🌏🌟';
    const pages = paginate(text, 2);
    expect(pages.length).toBe(2);
    expect(pages[0]).toBe('🌍🌎');
    expect(pages[1]).toBe('🌏🌟');
  });
});