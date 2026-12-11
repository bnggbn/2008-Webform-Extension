import * as path from 'path';
import * as vscode from 'vscode';
import * as ts from 'typescript';
import { parseAspxEmbeddedRegions } from '../parser/embedded/embeddedRegionParser';
import { resolveMarkupResource } from '../resolver/markupResourceResolver';
import { readAttribute } from '../parser/embedded/htmlOpenTagParser';
import { projectAspxEmbeddedRegions } from '../projection/aspxEmbeddedProjection';
import { ScriptSource, withJavaScriptProject } from '../services/embedded/javascript/javaScriptProject';
import { WorkspaceScanner } from '../scanner/workspaceScanner';
import { tryReadFile } from '../utils/fileUtils';
import { positionAt } from '../utils/textUtils';

export class EmbeddedJavaScriptDefinitionProvider implements vscode.DefinitionProvider, vscode.ReferenceProvider,
  vscode.CompletionItemProvider, vscode.HoverProvider {
  constructor(private readonly scanner: WorkspaceScanner) {}

  provideDefinition(document: vscode.TextDocument, position: vscode.Position): vscode.Definition {
    const reverse = document.languageId === 'javascript';
    const locations = this.query(document, position, false, true);
    return reverse && locations.length !== 1 ? [] : locations;
  }

  provideReferences(document: vscode.TextDocument, position: vscode.Position,
    context: vscode.ReferenceContext): vscode.Location[] {
    return this.query(document, position, true, context.includeDeclaration);
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    if (!isJavaScriptPosition(document, position)) {
      return undefined;
    }
    return withJavaScriptProject(this.collectSources(document.fileName), document.fileName, document.offsetAt(position),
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
    return withJavaScriptProject(this.collectSources(document.fileName), document.fileName, document.offsetAt(position),
      (service, file, at) => (service.getCompletionsAtPosition(file, at, {})?.entries ?? []).map(entry => {
        const kind = entry.kind === ts.ScriptElementKind.functionElement ? vscode.CompletionItemKind.Function :
          entry.kind === ts.ScriptElementKind.memberFunctionElement ? vscode.CompletionItemKind.Method :
          entry.kind === ts.ScriptElementKind.keyword ? vscode.CompletionItemKind.Keyword : vscode.CompletionItemKind.Variable;
        const completion = new vscode.CompletionItem(entry.name, kind);
        completion.sortText = entry.sortText;
        return completion;
      }), true) ?? [];
  }

  private query(document: vscode.TextDocument, position: vscode.Position, references: boolean, includeDeclaration: boolean) {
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
    for (const root of roots) {
      const sources = this.collectSources(root);
      const origin = sources.find(source => path.relative(source.path, sourcePath) === '');
      if (!origin) {
        continue;
      }
      const results = withJavaScriptProject(sources, origin.path, offset, (service, file, at, mapSpan) => {
        const spans = references
          ? (service.findReferences(file, at) ?? []).flatMap(result => result.references)
              .filter(reference => includeDeclaration || !reference.isDefinition)
          : (service.getDefinitionAtPosition(file, at) ?? []);
        return spans.flatMap(({ fileName, textSpan }) => {
          const target = mapSpan(fileName, textSpan);
          return target ? [target] : [];
        });
      }) ?? [];
      if (reverse && !references && (results.length !== 1 || !sources.some(source =>
        source.path === results[0].path && source.markup))) {
        return [];
      }
      for (const result of results) {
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

  private collectSources(root: string): ScriptSource[] {
    const sources = new Map<string, ScriptSource>();
    const visit = (file: string, markup: boolean): void => {
      if (sources.has(file)) {
        return;
      }
      const uri = vscode.Uri.file(file);
      const text = vscode.workspace.textDocuments.find(document => document.uri.toString() === uri.toString())?.getText()
        ?? tryReadFile(file);
      if (text === undefined) {
        return;
      }
      sources.set(file, { path: file, text, markup });
      if (!markup) {
        return;
      }
      const controls = new Map<string, string>();
      const userControls: string[] = [];
      parseAspxEmbeddedRegions(text, {
        directive(kind, attributes) {
          const value = (name: string) => attributes.find(attribute => attribute.name.toLowerCase() === name)?.value;
          if (kind === 'register') {
            const prefix = value('tagprefix');
            const name = value('tagname');
            const src = value('src');
            if (prefix && name && src) {
              controls.set((prefix + ':' + name).toLowerCase(), src);
            }
          } else if (kind === 'page' || kind === 'master') {
            const master = resolveMarkupResource(file, value('masterpagefile'), /\.master$/i);
            if (master) {
              visit(master, true);
            }
          }
        },
        tag(tag) {
          const name = tag.name.toLowerCase();
          if (name.includes(':')) {
            userControls.push(name);
          }
          if (name === 'script' && readAttribute(tag.raw, 'runat')?.toLowerCase() !== 'server') {
            const src = resolveMarkupResource(root, readAttribute(tag.raw, 'src'), /\.js$/i);
            if (src) {
              visit(src, false);
            }
          }
        },
      });
      for (const name of userControls) {
        const control = resolveMarkupResource(file, controls.get(name), /\.ascx$/i);
        if (control) {
          visit(control, true);
        }
      }
    };
    visit(root, true);
    return [...sources.values()];
  }
}

function isJavaScriptPosition(document: vscode.TextDocument, position: vscode.Position): boolean {
  const offset = document.offsetAt(position);
  return projectAspxEmbeddedRegions(document.getText()).some(region =>
    region.language === 'javascript' && offset >= region.documentStart && offset <= region.documentEnd);
}
