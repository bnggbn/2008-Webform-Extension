import * as fs from 'fs';
import * as vscode from 'vscode';

import { pathKey } from './pathUtils';

export function tryReadFile(path: string): string | undefined {
  const openDocument = vscode.workspace.textDocuments.find(document =>
    document.uri.scheme === 'file' && pathKey(document.fileName) === pathKey(path)
  );
  if (openDocument) {
    return openDocument.getText();
  }

  try {
    return fs.readFileSync(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  }
}
