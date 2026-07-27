/**
 * reader.test.ts — Reader state-machine contract.
 *
 * Pins behaviors that would silently regress if refactored:
 *   - Generation counter self-cancels slow loads when a newer openUri wins.
 *   - clampPage handles NaN / Infinity / out-of-range / empty state.
 *   - setPage is a no-op when the clamped value equals the current page.
 *   - jumpTo(NaN) does nothing (no fire, no persist).
 *   - stop() is idempotent.
 *   - persistProgress is skipped when rememberProgress is false.
 *   - fire() swallows listener errors so a misbehaving host can't crash the
 *     command handler.
 */

import { vi, describe, it, expect, beforeEach, beforeAll } from 'vitest';

interface TestConfig {
  charsPerPage: number;
  pageStep: number;
  stripMarkdown: boolean;
  trimWhitespace: boolean;
  rememberProgress: boolean;
  statusBarPrefix: string;
}

// vi.hoisted runs the factory BEFORE any imports so the mock factory and the
// test bodies can share mutable state. Declare all state here.
const hoisted = vi.hoisted(() => {
  const cfgRef: { current: TestConfig } = {
    current: {
      charsPerPage: 10,
      pageStep: 1,
      stripMarkdown: false,
      trimWhitespace: false,
      rememberProgress: true,
      statusBarPrefix: '',
    },
  };
  const memRef: {
    data: Record<string, unknown>;
    calls: Array<[string, unknown]>;
    failNext: Error | null;
    failAll: Error | null;
  } = {
    data: {},
    calls: [],
    failNext: null,
    failAll: null,
  };
  return { cfgRef, memRef };
});

vi.mock('vscode', () => ({
  workspace: {
    getConfiguration: () => ({
      get: <T>(k: string): T => {
        const c = hoisted.cfgRef.current;
        switch (k) {
          case 'charsPerPage': return c.charsPerPage as unknown as T;
          case 'pageStep': return c.pageStep as unknown as T;
          case 'stripMarkdown': return c.stripMarkdown as unknown as T;
          case 'trimWhitespace': return c.trimWhitespace as unknown as T;
          case 'rememberProgress': return c.rememberProgress as unknown as T;
          case 'statusBarPrefix': return c.statusBarPrefix as unknown as T;
          default: return null as unknown as T;
        }
      },
    }),
    asRelativePath: (uri: { fsPath: string }) => uri.fsPath.split('/').pop() ?? uri.fsPath,
  },
  window: {
    showOpenDialog: vi.fn(),
    showErrorMessage: vi.fn(),
  },
  Uri: {
    file: (p: string) => ({ fsPath: p, toString: () => `file://${p}` }),
  },
}));

const loadFileMock = vi.fn();
const isSupportedMock = vi.fn(() => true);

vi.mock('../fileLoader', () => ({
  loadFile: (...args: unknown[]) => (loadFileMock as any)(...args),
  isSupported: (...args: unknown[]) => (isSupportedMock as any)(...args),
  SUPPORTED_EXTENSIONS: ['.md', '.markdown', '.txt'],
}));

import { Reader } from '../reader';
import { ProgressStore } from '../progress';

function makeMemento() {
  return {
    get: vi.fn((k: string, d?: unknown) => (hoisted.memRef.data[k] ?? d) as unknown),
    update: vi.fn(async (k: string, v: unknown) => {
      if (hoisted.memRef.failAll) {
        throw hoisted.memRef.failAll;
      }
      hoisted.memRef.calls.push([k, v]);
      hoisted.memRef.data[k] = v;
    }),
  };
}

beforeEach(() => {
  hoisted.cfgRef.current = {
    charsPerPage: 10,
    pageStep: 1,
    stripMarkdown: false,
    trimWhitespace: false,
    rememberProgress: true,
    statusBarPrefix: '',
  };
  loadFileMock.mockReset();
  isSupportedMock.mockReset();
  isSupportedMock.mockReturnValue(true);
  hoisted.memRef.calls.length = 0;
  hoisted.memRef.data = {};
  hoisted.memRef.failNext = null;
  hoisted.memRef.failAll = null;
});

function makeReader() {
  const states: Array<unknown> = [];
  const progress = new ProgressStore(makeMemento() as any);
  const reader = new Reader(
    { onStateChange: (s) => states.push(s) },
    progress,
  );
  return { reader, states, progress };
}

function sample(text: string, encoding: 'utf-8' | 'gb18030' = 'utf-8') {
  return { text, encoding, uri: undefined as any, size: text.length };
}

const u = (p: string) => ({ fsPath: p, toString: () => `file://${p}` } as any);

describe('Reader.openUri — generation counter', () => {
  it('a slow older openUri does NOT clobber a newer one', async () => {
    const { reader, states } = makeReader();
    const u1 = u('/old.txt');
    const u2 = u('/new.txt');
    let resolveSlow: (v: unknown) => void = () => undefined;
    const slow = new Promise<unknown>((r) => (resolveSlow = r));
    loadFileMock.mockImplementation((uri: any) =>
      uri.fsPath === '/old.txt' ? slow : Promise.resolve(sample('NEW')),
    );
    const p1 = reader.openUri(u1);
    const p2 = reader.openUri(u2);
    await p2;
    resolveSlow(sample('OLD'));
    await p1;
    expect((reader.state as any).filePath).toBe('/new.txt');
    const finalState = states[states.length - 1] as any;
    expect(finalState?.filePath).toBe('/new.txt');
  });
});

describe('Reader.clampPage / setPage / jumpTo', () => {
  // Shared fixture: ~3000 chars of single-character tokens => ~300 pages at
  // charsPerPage=10. Built once for the whole suite so we don't repeat
  // 3000-iteration Array.from allocations per test.
  let longText: string;
  beforeAll(() => {
    longText = Array.from({ length: 3000 }, () => 'x').join(' ');
  });

  async function loadedReader() {
    const r = makeReader();
    loadFileMock.mockResolvedValue(sample(longText));
    await r.reader.openUri(u('/x/a.txt'));
    r.states.length = 0;
    return r;
  }

  it('setPage(n) where clamped === current is a no-op (no fire, no persist)', async () => {
    const { reader, states } = await loadedReader();
    hoisted.memRef.calls.length = 0;
    reader.jumpTo(0);
    expect(states.length).toBe(0);
    expect(hoisted.memRef.calls.length).toBe(0);
  });

  it('jumpTo(NaN) is a no-op', async () => {
    const { reader, states } = await loadedReader();
    reader.jumpTo(Number.NaN);
    expect(states.length).toBe(0);
  });

  it('jumpTo out-of-range clamps to last page', async () => {
    const { reader } = await loadedReader();
    reader.jumpTo(999);
    expect((reader.state as any).currentPage).toBe((reader.state as any).totalPages - 1);
  });

  it('jumpTo negative clamps to 0', async () => {
    const { reader } = await loadedReader();
    reader.jumpTo(-7);
    expect((reader.state as any).currentPage).toBe(0);
  });

  it('next/prev respect pageStep', async () => {
    hoisted.cfgRef.current.pageStep = 3;
    const { reader } = await loadedReader();
    const start = (reader.state as any).currentPage;
    reader.next();
    expect((reader.state as any).currentPage).toBe(start + 3);
    // next() again advances by another full step (cumulative), proving the
    // step is read from config on every call rather than captured once.
    reader.next();
    expect((reader.state as any).currentPage).toBe(start + 6);
    // prev() subtracts the same configured step.
    reader.prev();
    expect((reader.state as any).currentPage).toBe(start + 3);
  });

  it('nextBig / prevBig use a step of 10', async () => {
    const { reader } = await loadedReader();
    const start = (reader.state as any).currentPage;
    reader.nextBig();
    expect((reader.state as any).currentPage).toBe(start + 10);
    reader.prevBig();
    expect((reader.state as any).currentPage).toBe(start);
  });

  it('restart goes back to page 0', async () => {
    const { reader } = await loadedReader();
    reader.nextBig();
    reader.restart();
    expect((reader.state as any).currentPage).toBe(0);
  });
});

describe('Reader.stop()', () => {
  it('is idempotent when there is no state yet', () => {
    const { reader, states } = makeReader();
    reader.stop();
    reader.stop();
    expect(states.length).toBe(0);
  });

  it('clears state and emits null after a load', async () => {
    const { reader, states } = makeReader();
    loadFileMock.mockResolvedValue(sample('hello'));
    await reader.openUri(u('/x/a.txt'));
    states.length = 0;
    reader.stop();
    expect(reader.state).toBeNull();
    expect(states.length).toBe(1);
    expect(states[0]).toBeNull();
  });

  it('next() after stop() is a no-op', async () => {
    const { reader } = makeReader();
    loadFileMock.mockResolvedValue(sample('hello'));
    await reader.openUri(u('/x/a.txt'));
    reader.stop();
    reader.next();
    expect(reader.state).toBeNull();
  });
});

describe('Reader.persistProgress()', () => {
  it('is skipped when rememberProgress=false', async () => {
    hoisted.cfgRef.current.rememberProgress = false;
    const { reader } = makeReader();
    loadFileMock.mockResolvedValue(sample('hello'));
    await reader.openUri(u('/x/a.txt'));
    hoisted.memRef.calls.length = 0;
    reader.next();
    expect(hoisted.memRef.calls.length).toBe(0);
  });

  it('logs but does not throw when ProgressStore.set rejects', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { reader } = makeReader();
    loadFileMock.mockResolvedValue(sample('hello'));
    // Configure failAll BEFORE openUri so the very first persistProgress
    // triggered by openUri is the one that fails (and the openUri's
    // persistProgress also won't be affected by stale state).
    hoisted.memRef.failAll = new Error('disk full');
    await reader.openUri(u('/x/a.txt'));
    // Flush the write chain microtasks: openUri's persistProgress queued
    // a set() that calls memento.update which throws.
    await new Promise((r) => setTimeout(r, 20));
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining('failed to persist reading progress'),
      expect.any(Error),
    );
    errSpy.mockRestore();
  });
});

describe('Reader.fire() listener error handling', () => {
  it('swallows a throwing listener so the command handler does not crash', async () => {
    const reader = new Reader({
      onStateChange: () => {
        throw new Error('boom');
      },
    });
    loadFileMock.mockResolvedValue(sample('hello'));
    await expect(reader.openUri(u('/x/a.txt'))).resolves.toBeUndefined();
    expect(reader.state).not.toBeNull();
  });
});

describe('Reader.openUri error path', () => {
  it('shows an error message and clears state on load failure', async () => {
    const showErr = vi.fn();
    const vscode = await import('vscode');
    (vscode.window as any).showErrorMessage = showErr;
    const { reader, states } = makeReader();
    loadFileMock.mockRejectedValue(new Error('disk broken'));
    await reader.openUri(u('/x/a.txt'));
    expect(showErr).toHaveBeenCalledWith(expect.stringContaining('disk broken'));
    expect(reader.state).toBeNull();
    expect(states[states.length - 1]).toBeNull();
  });

  it('shows an error message and clears state when paginate throws', async () => {
    const showErr = vi.fn();
    const vscode = await import('vscode');
    (vscode.window as any).showErrorMessage = showErr;
    hoisted.cfgRef.current.charsPerPage = Number.NaN;
    const { reader, states } = makeReader();
    loadFileMock.mockResolvedValue(sample('hello'));
    await reader.openUri(u('/x/a.txt'));
    expect(showErr).toHaveBeenCalledWith(expect.stringContaining('分页失败'));
    expect(reader.state).toBeNull();
    expect(states[states.length - 1]).toBeNull();
  });
});