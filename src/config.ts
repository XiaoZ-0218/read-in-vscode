/**
 * config.ts — single source of truth for `readInVscode.*` settings.
 *
 * Shared between `extension.ts` (host wiring) and `reader.ts` (state machine)
 * so the 6 settings are declared once and consumed consistently.
 *
 * Adding a new setting:
 *   1. Add a `minimum` / `maximum` / `default` in `package.json`'s
 *      `contributes.configuration.properties`.
 *   2. Add the key to {@link CONFIG_KEYS} below.
 *   3. Add the field to {@link ReadConfig}.
 *   4. Add it to `touched` in `extension.ts`'s `onDidChangeConfiguration`.
 */

import * as vscode from 'vscode';

export interface ReadConfig {
  charsPerPage: number;
  pageStep: number;
  stripMarkdown: boolean;
  trimWhitespace: boolean;
  rememberProgress: boolean;
  statusBarPrefix: string;
}

/** Every `readInVscode.*` key the extension reacts to. */
export const CONFIG_KEYS = [
  'charsPerPage',
  'pageStep',
  'stripMarkdown',
  'trimWhitespace',
  'rememberProgress',
  'statusBarPrefix',
] as const;

export type ReadConfigKey = typeof CONFIG_KEYS[number];

/** Read all 6 settings in a single VS Code configuration pass. */
export function getReadConfig(): ReadConfig {
  const c = vscode.workspace.getConfiguration('readInVscode');
  return {
    charsPerPage: c.get<number>('charsPerPage') ?? 30,
    pageStep: c.get<number>('pageStep') ?? 1,
    stripMarkdown: c.get<boolean>('stripMarkdown') ?? true,
    trimWhitespace: c.get<boolean>('trimWhitespace') ?? true,
    rememberProgress: c.get<boolean>('rememberProgress') ?? true,
    statusBarPrefix: c.get<string>('statusBarPrefix') ?? '📖 ',
  };
}