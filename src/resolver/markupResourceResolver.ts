import * as path from 'path';
import * as vscode from 'vscode';

export function resolveMarkupResource(file: string, value: string | undefined, extension: RegExp): string | undefined {
  const raw = value?.trim();
  if (!raw || raw.includes('<%') || /^(?:[\w+-]+:|[/\\]{2})/.test(raw)) {
    return undefined;
  }
  const clean = raw.split(/[?#]/, 1)[0];
  if (!extension.test(clean)) {
    return undefined;
  }
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file));
  const base = folder?.uri.fsPath ?? path.dirname(file);
  const target = clean.startsWith('~/') || clean.startsWith('/')
    ? path.resolve(base, clean.replace(/^~?\//, '')) : path.resolve(path.dirname(file), clean);
  const relative = path.relative(base, target);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    return undefined;
  }
  return target;
}
