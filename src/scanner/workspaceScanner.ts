import { tryReadFile } from '../utils/fileUtils';
import * as vscode from 'vscode';
import { WebFormsSettings } from '../config/settings';
import { parseDirectiveInfo } from '../parser/directiveParser';
import { resolveWebFormEntry } from '../resolver/relationshipResolver';
import { WebFormEntry } from '../models/webFormEntry';
import { isMarkupFile, isRelevantCodeFile, pathKey } from '../utils/pathUtils';

export class WorkspaceScanner {
  private readonly byMarkup = new Map<string, WebFormEntry>();
  private readonly byCode = new Map<string, Set<WebFormEntry>>();
  private readonly knownCodeFiles = new Set<string>();
  private refreshing?: Promise<void>;

  constructor(private readonly settings: WebFormsSettings) {}

  refresh(): Promise<void> {
    return this.refreshing ??= this.scan().finally(() => { this.refreshing = undefined; });
  }

  private async scan(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const files = (await Promise.all(folders.map(folder => this.collectFiles(folder)))).flat();
    this.byMarkup.clear();
    this.byCode.clear();
    this.knownCodeFiles.clear();

    for (const filePath of files) {
      if (isRelevantCodeFile(filePath)) {
        this.knownCodeFiles.add(filePath);
      } else {
        const entry = this.buildEntry(filePath);
        if (entry) {
          this.indexEntry(entry);
        }
      }
    }
  }

  refreshFile(filePath: string): void {
    this.trackCodeFile(filePath, true);
    const owners = this.entriesForPath(filePath);
    if (owners.length === 0) {
      const entry = this.buildEntry(filePath);
      if (entry) this.indexEntry(entry);
      return;
    }
    for (const previous of owners) {
      this.removeEntry(previous);
      const entry = this.buildEntry(previous.markupPath);
      if (entry) this.indexEntry(entry);
    }
  }

  removeFile(filePath: string): void {
    this.trackCodeFile(filePath, false);
    for (const entry of this.entriesForPath(filePath)) {
      this.removeEntry(entry);
      if (!isMarkupFile(filePath)) this.refreshFile(entry.markupPath);
    }
  }

  private entriesForPath(filePath: string): WebFormEntry[] {
    const key = pathKey(filePath);
    const markup = this.byMarkup.get(key);
    return markup ? [markup] : [...(this.byCode.get(key) ?? [])];
  }

  getEntryForFile(filePath: string): WebFormEntry | undefined {
    const entries = this.entriesForPath(filePath);
    if (entries.length > 1) return undefined;
    return entries[0] ?? this.buildEntry(filePath);
  }

  getAllEntries(): WebFormEntry[] {
    return Array.from(this.byMarkup.values());
  }

  getAllCodeFilePaths(): string[] {
    return Array.from(this.knownCodeFiles.values());
  }

  getImpactedPaths(filePath: string): string[] {
    const paths = new Set([filePath]);
    for (const entry of this.entriesForPath(filePath)) {
      paths.add(entry.markupPath);
      if (entry.codeBehindPath) paths.add(entry.codeBehindPath);
      if (entry.designerPath) paths.add(entry.designerPath);
    }
    return [...paths];
  }

  private buildEntry(filePath: string): WebFormEntry | undefined {
    if (isMarkupFile(filePath)) {
      const markup = tryReadFile(filePath);
      if (markup === undefined) {
        return undefined;
      }
      const directive = parseDirectiveInfo(markup, filePath);
      return resolveWebFormEntry(filePath, directive);
    }

    const entry = isRelevantCodeFile(filePath) ? resolveWebFormEntry(filePath) : undefined;
    return entry ? this.buildEntry(entry.markupPath) : undefined;
  }

  private async collectFiles(folder: vscode.WorkspaceFolder): Promise<string[]> {
    const matches = await Promise.all(this.settings.includeGlobs.map(glob => vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, glob),
      this.settings.excludeGlobsPattern
    )));

    return [...new Set(matches.flat()
      .map(uri => uri.fsPath)
      .filter(filePath => (isMarkupFile(filePath) || isRelevantCodeFile(filePath)) && !this.shouldSkipCodeFile(filePath)))];
  }

  private shouldSkipCodeFile(filePath: string): boolean {
    const lower = filePath.replace(/\//g, '\\').toLowerCase();
    return (
      lower.endsWith('.g.cs') ||
      lower.endsWith('.g.i.cs') ||
      lower.endsWith('assemblyinfo.cs') ||
      lower.endsWith('.designer.cs.cs') ||
      lower.includes('\\obj\\') ||
      lower.includes('\\bin\\')
    );
  }

  private indexEntry(entry: WebFormEntry): void {
    const previous = this.byMarkup.get(pathKey(entry.markupPath));
    if (previous) this.removeEntry(previous);
    this.byMarkup.set(pathKey(entry.markupPath), entry);
    for (const file of [entry.codeBehindPath, entry.designerPath]) {
      if (!file) continue;
      const key = pathKey(file);
      const owners = this.byCode.get(key) ?? new Set<WebFormEntry>();
      owners.add(entry);
      this.byCode.set(key, owners);
    }
  }

  private removeEntry(entry: WebFormEntry): void {
    this.byMarkup.delete(pathKey(entry.markupPath));
    for (const file of [entry.codeBehindPath, entry.designerPath]) {
      if (!file) continue;
      const key = pathKey(file);
      const owners = this.byCode.get(key);
      owners?.delete(entry);
      if (owners?.size === 0) this.byCode.delete(key);
    }
  }

  private trackCodeFile(filePath: string, present: boolean): void {
    if (!isRelevantCodeFile(filePath) || this.shouldSkipCodeFile(filePath)) {
      return;
    }

    if (present) {
      this.knownCodeFiles.add(filePath);
      return;
    }

    this.knownCodeFiles.delete(filePath);
  }
}
