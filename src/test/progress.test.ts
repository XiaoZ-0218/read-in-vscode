/**
 * progress.test.ts — Memento write chain + storage shape validation.
 *
 * The single write chain is the only thing standing between concurrent page
 * flips and a corrupted progress map. These tests pin the contract:
 *   1. Sequential writes produce one memento.update per write, in order.
 *   2. A failed write does NOT poison the chain for subsequent writes.
 *   3. A corrupted memento shape (null, array, primitive) is treated as empty
 *      and any malformed entries within an otherwise-valid map are dropped.
 *   4. keyFor() falls back to uri.toString() when the file is outside any
 *      workspace folder (asRelativePath returns a `../...` prefix).
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

// Mutable holders shared with the mock factory. The factory captures the
// same object references so direct mutations in tests are visible.
const state: {
  relativePath: (uri: { fsPath: string }) => string;
  stored: Record<string, unknown>;
  rawStored: unknown;
  calls: Array<[string, unknown]>;
} = {
  relativePath: (u) => u.fsPath.split('/').pop() ?? u.fsPath,
  stored: {},
  rawStored: undefined,
  calls: [],
};

vi.mock('vscode', () => ({
  workspace: {
    asRelativePath: (uri: { fsPath: string }) => state.relativePath(uri),
  },
}));

// Import after vi.mock so the module sees the stubbed vscode.
import { ProgressStore } from '../progress';

function makeMemento() {
  return {
    get: vi.fn((k: string, d?: unknown) => {
      if (state.rawStored !== undefined) {
        return state.rawStored as unknown;
      }
      return (state.stored[k] ?? d) as unknown;
    }),
    update: vi.fn(async (k: string, v: unknown) => {
      state.calls.push([k, v]);
      state.stored[k] = v;
      state.rawStored = undefined;
    }),
  };
}

beforeEach(() => {
  state.calls.length = 0;
  state.stored = {};
  state.rawStored = undefined;
  state.relativePath = (u) => u.fsPath.split('/').pop() ?? u.fsPath;
});

const uri = (p: string) => ({ fsPath: p, toString: () => `file://${p}` } as any);

describe('ProgressStore write chain', () => {
  it('serializes concurrent set() calls so no write is lost', async () => {
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    const u = uri('/x/a.txt');
    await Promise.all([
      ps.set(u, { page: 1, updatedAt: 1 }),
      ps.set(u, { page: 2, updatedAt: 2 }),
      ps.set(u, { page: 3, updatedAt: 3 }),
    ]);
    expect(ps.get(u)?.page).toBe(3);
    expect(state.calls.length).toBe(3);
    expect((state.calls.at(-1)![1] as any)['a.txt'].page).toBe(3);
  });

  it('a failing set does NOT poison subsequent writes', async () => {
    const mem = makeMemento();
    mem.update.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    const ps = new ProgressStore(mem as any);
    const u = uri('/x/a.txt');
    await expect(ps.set(u, { page: 1, updatedAt: 1 })).rejects.toThrow('boom');
    await expect(ps.set(u, { page: 2, updatedAt: 2 })).resolves.toBeUndefined();
    expect(ps.get(u)?.page).toBe(2);
    expect(mem.update).toHaveBeenCalledTimes(2);
  });
});

describe('ProgressStore shape validation', () => {
  it('treats a null memento value as empty', () => {
    state.rawStored = null;
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    expect(ps.get(uri('/x/a.txt'))).toBeUndefined();
  });

  it('treats an array memento value as empty', () => {
    state.rawStored = [];
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    expect(ps.get(uri('/x/a.txt'))).toBeUndefined();
  });

  it('drops entries with non-integer page values', () => {
    state.rawStored = { 'a.txt': { page: 'oops' as any, updatedAt: 1 } };
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    expect(ps.get(uri('/x/a.txt'))).toBeUndefined();
  });

  it('drops entries with negative page values', () => {
    state.rawStored = { 'a.txt': { page: -1, updatedAt: 1 } };
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    expect(ps.get(uri('/x/a.txt'))).toBeUndefined();
  });

  it('a new set after corruption writes a clean map', async () => {
    state.rawStored = { 'a.txt': { page: 'bad' as any } };
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    await ps.set(uri('/x/a.txt'), { page: 5, updatedAt: 7 });
    const written = state.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(written['a.txt']).toEqual({ page: 5, updatedAt: 7 });
  });
});

describe('ProgressStore keyFor()', () => {
  it('uses asRelativePath when the file is inside a workspace folder', async () => {
    state.relativePath = (u) => `novels/${u.fsPath.split('/').pop()}`;
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    await ps.set(uri('/repo/novels/a.txt'), { page: 1, updatedAt: 1 });
    const written = state.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(Object.keys(written ?? {})).toContain('novels/a.txt');
  });

  it('falls back to uri.toString() when asRelativePath returns a `..` prefix', async () => {
    state.relativePath = () => '../outside.txt';
    const mem = makeMemento();
    const ps = new ProgressStore(mem as any);
    await ps.set(uri('/outside.txt'), { page: 1, updatedAt: 1 });
    const written = state.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(Object.keys(written ?? {})).toContain('file:///outside.txt');
  });
});