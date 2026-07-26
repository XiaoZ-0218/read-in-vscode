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

export class ProgressStore {
  /**
   * Single-slot write chain to avoid read-modify-write races on the shared
   * `STORAGE_KEY`. Every `set` / `clear` / `clearAll` is funnelled through
   * this promise, so concurrent page-flip bursts can't overwrite each other
   * with stale snapshots.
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
    return this.memento.get<ProgressMap>(STORAGE_KEY, {});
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

  async clear(uri: vscode.Uri): Promise<void> {
    const next = this.writeChain.then(async () => {
      const map = this.readMap();
      const key = this.keyFor(uri);
      if (!(key in map)) return;
      delete map[key];
      await this.memento.update(STORAGE_KEY, map);
    });
    this.writeChain = next.catch(() => undefined);
    return next;
  }

  async clearAll(): Promise<void> {
    const next = this.writeChain.then(async () => {
      await this.memento.update(STORAGE_KEY, {});
    });
    this.writeChain = next.catch(() => undefined);
    return next;
  }
}
