import * as path from 'path';
import * as vscode from 'vscode';
import * as ts from 'typescript';
import { resolveMarkupResource } from '../resolver/markupResourceResolver';
import { projectAspxEmbeddedRegions } from '../projection/aspxEmbeddedProjection';
import { ScriptSource, withJavaScriptProject } from '../services/embedded/javascript/javaScriptProject';
import { WorkspaceScanner } from '../scanner/workspaceScanner';
import { tryReadFile } from '../utils/fileUtils';
import { positionAt } from '../utils/textUtils';

export class EmbeddedJavaScriptDefinitionProvider implements vscode.DefinitionProvider, vscode.ReferenceProvider,
  vscode.CompletionItemProvider, vscode.HoverProvider {
  constructor(private readonly scanner: WorkspaceScanner) {}

  provideDefinition(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken) {
    return this.query(document, position, false, true, token);
  }

  provideReferences(document: vscode.TextDocument, position: vscode.Position,
    context: vscode.ReferenceContext, token: vscode.CancellationToken) {
    return this.query(document, position, true, context.includeDeclaration, token);
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    if (!isJavaScriptPosition(document, position)) {
      return undefined;
    }
    return withJavaScriptProject(this.readSources(this.collectPaths(document.fileName)), document.fileName, document.offsetAt(position),
      (service, file, at, mapSpan) => {
        const info = service.getQuickInfoAtPosition(file, at);
        const span = info && mapSpan(file, info.textSpan);
        if (!info || !span) {
          return undefined;
        }
        const signature = new vscode.MarkdownString().appendCodeblock(
          ts.displayPartsToString(info.displayParts), 'javascript');
        const description = new vscode.MarkdownString().appendText(ts.displayPartsToString(info.documentation));
        return new vscode.Hover([signature, description],
          new vscode.Range(document.positionAt(span.start), document.positionAt(span.end)));
      }, true);
  }

  provideCompletionItems(document: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem[] {
    if (!isJavaScriptPosition(document, position)) {
      return [];
    }
    return withJavaScriptProject(this.readSources(this.collectPaths(document.fileName)), document.fileName, document.offsetAt(position),
      (service, file, at) => (service.getCompletionsAtPosition(file, at, {})?.entries ?? []).map(entry => {
        const kind = entry.kind === ts.ScriptElementKind.functionElement ? vscode.CompletionItemKind.Function :
          entry.kind === ts.ScriptElementKind.memberFunctionElement ? vscode.CompletionItemKind.Method :
          entry.kind === ts.ScriptElementKind.keyword ? vscode.CompletionItemKind.Keyword : vscode.CompletionItemKind.Variable;
        const completion = new vscode.CompletionItem(entry.name, kind);
        completion.sortText = entry.sortText;
        return completion;
      }), true) ?? [];
  }

  private async query(document: vscode.TextDocument, position: vscode.Position, references: boolean,
    includeDeclaration: boolean, token: vscode.CancellationToken): Promise<vscode.Location[]> {
    const reverse = document.languageId === 'javascript';
    const sourcePath = document.fileName;
    const offset = document.offsetAt(position);
    const locations = new Map<string, vscode.Location>();
    if (!reverse && !isJavaScriptPosition(document, position)) {
      return [];
    }
    const roots = reverse ? this.scanner.getAllEntries()
      .filter(entry => entry.kind === 'page')
      .map(entry => entry.markupPath) : [sourcePath];
    const version = document.version;
    let previous: ScriptSource[] = [];
    let resumeTime = Date.now();
    let binding: string | undefined;
    for (const root of roots) {
      // Allow the Extension Host to deliver cancellation while visiting many page contexts.
      if (Date.now() - resumeTime >= 40) {
        await new Promise<void>(resolve => setImmediate(resolve));
        previous = [];
        resumeTime = Date.now();
      }
      if (token.isCancellationRequested || document.version !== version) return [];
      const paths = this.collectPaths(root);
      const origin = [...paths.keys()].find(file => path.relative(file, sourcePath) === '');
      if (!origin) {
        continue;
      }
      const sources = this.readSources(paths, previous);
      previous = sources;
      const resolution = withJavaScriptProject(sources, origin, offset, (service, file, at, mapSpan) => {
        const definitions = service.getDefinitionAtPosition(file, at) ?? [];
        const targets = definitions.map(d => mapSpan(d.fileName, d.textSpan));
        if (!references) return { results: targets, targets };
        const spans = (service.findReferences(file, at) ?? []).flatMap(result => result.references)
          .filter(reference => includeDeclaration || !reference.isDefinition);
        const results = spans.flatMap(({ fileName, textSpan }) => {
          const target = mapSpan(fileName, textSpan);
          return target ? [target] : [];
        });
        return { results, targets };
      });
      if (!resolution) continue;
      const { results, targets } = resolution;
      if (reverse) {
        if (targets.length !== 1 || !targets[0]) return [];
        const key = JSON.stringify(targets[0]);
        if (binding !== undefined && key !== binding) return [];
        binding = key;
      }
      for (const result of results) {
        if (!result) continue;
        const source = sources.find(item => item.path === result.path);
        if (!source || (reverse && !source.markup)) {
          continue;
        }
        const uri = vscode.Uri.file(result.path);
        const start = positionAt(source.text, result.start);
        const end = positionAt(source.text, result.end);
        locations.set(uri.toString() + ':' + result.start + ':' + result.end,
          new vscode.Location(uri, new vscode.Range(start.line, start.character, end.line, end.character)));
      }
    }
    return [...locations.values()];
  }

  private collectPaths(root: string): Map<string, boolean> {
    const files = new Map<string, boolean>();
    const visit = (file: string): void => {
      if (files.has(file)) return;
      files.set(file, true);
      const entry = this.scanner.getEntryForFile(file);
      if (!entry) return;
      for (const src of entry.scripts) {
        const script = resolveMarkupResource(root, src, /\.js$/i);
        if (script) files.set(script, false);
      }
      const master = resolveMarkupResource(file, entry.master, /\.master$/i);
      if (master) visit(master);
      for (const src of entry.controls) {
        const control = resolveMarkupResource(file, src, /\.ascx$/i);
        if (control) visit(control);
      }
    };
    visit(root);
    return files;
  }

  private readSources(paths: Map<string, boolean>, previous: ScriptSource[] = []): ScriptSource[] {
    // Keep only the preceding page's sources so shared masters and scripts can be reused.
    const reusable = new Map(previous.map(source => [source.path, source]));
    return [...paths].flatMap(([file, markup]) => {
      const existing = reusable.get(file);
      if (existing) return [existing];
      const text = tryReadFile(file);
      return text === undefined ? [] : [{ path: file, text, markup }];
    });
  }
}

function isJavaScriptPosition(document: vscode.TextDocument, position: vscode.Position): boolean {
  const offset = document.offsetAt(position);
  return projectAspxEmbeddedRegions(document.getText()).some(region =>
    region.language === 'javascript' && offset >= region.documentStart && offset <= region.documentEnd);
}
