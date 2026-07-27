/**
 * fileLoader.test.ts — 文件加载单元测试
 *
 * vscode 模块在纯 Node 测试环境下不可用, 故用 vi.mock 替换为最小 stub:
 *  - workspace.fs.readFile
 *  - Uri.file
 *
 * 测试目标:
 *  - isSupported() 后缀识别 (大小写不敏感, .md / .markdown / .txt)
 *  - loadFile() 对 BOM 的识别 (UTF-8 BOM / UTF-16 LE BOM / UTF-16 BE BOM)
 *  - loadFile() 对纯 UTF-8 / GB18030 文本的兜底解码
 *  - loadFile() 在 stripMarkdown=true 时调用 stripMarkdown 链路
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

// 共享 mock — 在 import fileLoader 之前先建好
const mockReadFile = vi.fn();

vi.mock('vscode', () => ({
  workspace: {
    fs: {
      readFile: (...args: unknown[]) => mockReadFile(...args),
    },
  },
  Uri: {
    file: (p: string) => ({ fsPath: p, toString: () => `file://${p}` }),
    parse: (s: string) => ({ fsPath: s.replace(/^file:\/\//, ''), toString: () => s }),
  },
}));

// 注: import 必须在 vi.mock 之后, 否则 vitest hoist 会失败
import { loadFile, isSupported, SUPPORTED_EXTENSIONS } from '../fileLoader';

beforeEach(() => {
  mockReadFile.mockReset();
});

const fakeUri = (p: string) =>
  ({ fsPath: p, toString: () => `file://${p}` }) as any;

describe('isSupported()', () => {
  it('accepts .md / .markdown / .txt (case-insensitive)', () => {
    expect(isSupported(fakeUri('/x/a.md'))).toBe(true);
    expect(isSupported(fakeUri('/x/a.markdown'))).toBe(true);
    expect(isSupported(fakeUri('/x/a.txt'))).toBe(true);
    expect(isSupported(fakeUri('/x/a.MD'))).toBe(true);
    expect(isSupported(fakeUri('/x/a.TxT'))).toBe(true);
  });

  it('rejects other extensions', () => {
    expect(isSupported(fakeUri('/x/a.js'))).toBe(false);
    expect(isSupported(fakeUri('/x/a.json'))).toBe(false);
    expect(isSupported(fakeUri('/x/a.html'))).toBe(false);
    expect(isSupported(fakeUri('/x/a'))).toBe(false);
  });

  it('exports SUPPORTED_EXTENSIONS list', () => {
    expect(SUPPORTED_EXTENSIONS).toBeDefined();
    expect(SUPPORTED_EXTENSIONS).toContain('.md');
    expect(SUPPORTED_EXTENSIONS).toContain('.markdown');
    expect(SUPPORTED_EXTENSIONS).toContain('.txt');
  });
});

describe('loadFile()', () => {
  it('decodes a UTF-8 BOM prefix', async () => {
    const payload = new TextEncoder().encode('hi 你好');
    const withBom = new Uint8Array([0xEF, 0xBB, 0xBF, ...payload]);
    mockReadFile.mockResolvedValue(withBom);

    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.encoding).toBe('utf-8-bom');
    expect(r.text).toBe('hi 你好');
  });

  it('decodes plain UTF-8 without BOM', async () => {
    mockReadFile.mockResolvedValue(new TextEncoder().encode('你好世界'));
    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.encoding).toBe('utf-8');
    expect(r.text).toBe('你好世界');
  });

  it('decodes UTF-16 LE (BOM FF FE)', async () => {
    // 用 Node 自带编码成 UTF-16LE 字节, 再手工加 BOM
    const text = 'hello';
    const enc = new TextEncoder(); // 不能用, 这里用 Buffer
    const body = Buffer.from(text, 'utf16le');
    const withBom = new Uint8Array([0xFF, 0xFE, ...body]);
    mockReadFile.mockResolvedValue(withBom);

    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.encoding).toBe('utf-16le');
    expect(r.text).toBe('hello');
  });

  it('decodes UTF-16 BE (BOM FE FF)', async () => {
    const text = '中';
    const swapped = Buffer.from(text, 'utf16le').swap16();
    const withBom = new Uint8Array([0xFE, 0xFF, ...swapped]);
    mockReadFile.mockResolvedValue(withBom);

    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.encoding).toBe('utf-16be');
    expect(r.text).toBe('中');
  });

  it('calls the stripper when stripMarkdown=true on a .md file', async () => {
    const md = '# 标题\n**粗体**';
    mockReadFile.mockResolvedValue(new TextEncoder().encode(md));

    const r = await loadFile(fakeUri('/x/a.md'), {
      stripMarkdown: true,
      trimWhitespace: false,
    });
    // 标题/粗体标记都应被去除
    expect(r.text).toContain('标题');
    expect(r.text).toContain('粗体');
    expect(r.text).not.toContain('**');
    expect(r.text).not.toMatch(/^#\s/m);
  });

  it('does NOT strip markdown when file is .txt even if opt is true', async () => {
    mockReadFile.mockResolvedValue(new TextEncoder().encode('# keep'));
    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: true,
      trimWhitespace: false,
    });
    expect(r.text).toContain('# keep');
  });

  it('normalizes whitespace when trimWhitespace=true', async () => {
    mockReadFile.mockResolvedValue(new TextEncoder().encode('  hello  \n\n\n world  '));
    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: false,
      trimWhitespace: true,
    });
    expect(r.text).not.toMatch(/\n\n\n/);
    // normalizeWhitespace collapses internal runs (e.g. triple-newline -> double)
    // and trims surrounding spaces around newlines; leading/trailing single spaces
    // are preserved by design.
    expect(r.text).toBe(' hello\n\nworld ');
  });

  it('returns the file uri alongside the result', async () => {
    mockReadFile.mockResolvedValue(new TextEncoder().encode('ok'));
    const uri = fakeUri('/x/a.txt');
    const r = await loadFile(uri, { stripMarkdown: false, trimWhitespace: false });
    expect(r.uri).toBe(uri);
    expect(r.text).toBe('ok');
  });

  it('propagates readFile errors', async () => {
    mockReadFile.mockRejectedValue(new Error('disk broken'));
    await expect(
      loadFile(fakeUri('/x/a.txt'), { stripMarkdown: false, trimWhitespace: false })
    ).rejects.toThrow('disk broken');
  });

  it('falls back to GB18030 when UTF-8 fatal=true throws', async () => {
    // GB18030-encoded "你好": 你 = C4 E3, 好 = BA C3. Invalid as UTF-8.
    const gb = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);
    mockReadFile.mockResolvedValue(gb);

    const r = await loadFile(fakeUri('/x/cn.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.encoding).toBe('gb18030');
    expect(r.text).toBe('你好');
  });

  it('handles a 0-byte file', async () => {
    mockReadFile.mockResolvedValue(new Uint8Array(0));
    const r = await loadFile(fakeUri('/x/empty.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.text).toBe('');
    expect(r.size).toBe(0);
    expect(r.encoding).toBe('utf-8');
  });

  it('reports the size as raw byte length', async () => {
    const payload = new TextEncoder().encode('12345');
    mockReadFile.mockResolvedValue(payload);
    const r = await loadFile(fakeUri('/x/a.txt'), {
      stripMarkdown: false,
      trimWhitespace: false,
    });
    expect(r.size).toBe(payload.byteLength);
  });

  it('strips markdown on .markdown (long extension)', async () => {
    const md = '# Title\n**bold**';
    mockReadFile.mockResolvedValue(new TextEncoder().encode(md));
    const r = await loadFile(fakeUri('/x/a.markdown'), {
      stripMarkdown: true,
      trimWhitespace: false,
    });
    expect(r.text).toContain('Title');
    expect(r.text).toContain('bold');
    expect(r.text).not.toContain('**');
  });
});