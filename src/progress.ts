import * as vscode from 'vscode';

/**
 * progress.ts — per-file page progress, persisted in `Memento`.
 *
 * Stored under the single key `readInVscode.progress` as a map from a stable
 * file key to a {@link ProgressEntry}. The key is the workspace-relative path
 * when the file lives in a workspace folder, otherwise the full Uri string so
 * that opening a loose file still remembers progress across sessions.
 */

export interface ProgressEntry {
  /** 0-based last read page index. */
  page: number;
  /** Unix ms when the entry was last written. */
  updatedAt: number;
}

interface ProgressMap {
  [key: string]: ProgressEntry;
}

const STORAGE_KEY = 'readInVscode.progress';

/**
 * Validate a value before treating it as a stored progress entry. A corrupted
 * memento (null, primitive, or an entry with a non-integer page) would
 * otherwise propagate NaN / -1 into the reader and produce broken state.
 */
function isProgressEntry(value: unknown): value is ProgressEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(v.page) &&
    (v.page as number) >= 0 &&
    Number.isFinite(v.updatedAt)
  );
}

/**
 * Validate the map shape before mutating it. Reject arrays / primitives /
 * null so a one-time storage corruption doesn't repeatedly crash writes.
 */
function isProgressMap(value: unknown): value is ProgressMap {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export class ProgressStore {
  /**
   * Single-slot write chain to avoid read-modify-write races on the shared
   * `STORAGE_KEY`. Every `set` is funnelled through this promise, so
   * concurrent page-flip bursts can't overwrite each other with stale snapshots.
   */
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly memento: vscode.Memento) {}

  /**
   * Stable, machine-independent key:
   *  - in-workspace (multi-root safe): `vscode.workspace.asRelativePath(uri, true)`
   *  - outside-workspace: `uri.toString()`
   * `asRelativePath(_, true)` prefixes the folder name in multi-root workspaces
   * so two `README.md` files don't collide.
   */
  private keyFor(uri: vscode.Uri): string {
    let rel: string;
    try {
      rel = vscode.workspace.asRelativePath(uri, true);
    } catch {
      rel = uri.fsPath;
    }
    if (rel && rel !== uri.fsPath && !rel.startsWith('..')) {
      return rel;
    }
    return uri.toString();
  }

  private readMap(): ProgressMap {
    const raw = this.memento.get<unknown>(STORAGE_KEY, {});
    if (!isProgressMap(raw)) return {};
    // Drop any entries that don't conform — partial corruption must not block
    // saving new entries for the rest of the map.
    const out: ProgressMap = {};
    for (const [k, v] of Object.entries(raw)) {
      if (isProgressEntry(v)) out[k] = v;
    }
    return out;
  }

  get(uri: vscode.Uri): ProgressEntry | undefined {
    const map = this.readMap();
    return map[this.keyFor(uri)];
  }

  async set(uri: vscode.Uri, entry: ProgressEntry): Promise<void> {
    const next = this.writeChain.then(async () => {
      const map = this.readMap();
      map[this.keyFor(uri)] = entry;
      await this.memento.update(STORAGE_KEY, map);
    });
    // Don't let one failure poison subsequent writes; swallow on the chain but
    // still surface the error to the caller.
    this.writeChain = next.catch(() => undefined);
    return next;
  }
}
