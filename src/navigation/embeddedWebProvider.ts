import * as vscode from 'vscode';
import { getLanguageService, TextDocument } from 'vscode-html-languageservice';
import { serverTagEnd } from '../parser/embedded/htmlOpenTagParser';
import { projectAspxEmbeddedRegions } from '../projection/aspxEmbeddedProjection';
import { createCssDocument, cssService } from '../services/embedded/css/aspxCssValidation';

const htmlService = getLanguageService();

function context(document: vscode.TextDocument, position: vscode.Position) {
  const text = document.getText();
  const offset = document.offsetAt(position);
  const serverStart = text.lastIndexOf('<%', offset);
  if (serverStart >= 0 && offset < (serverTagEnd(text, serverStart) ?? Infinity)) {
    return undefined;
  }
  const region = projectAspxEmbeddedRegions(text).find(item => offset >= item.documentStart && offset <= item.documentEnd);
  if (region?.language === 'javascript') {
    return undefined;
  }
  if (region) {
    const { document: embedded, stylesheet, prefixLength } = createCssDocument(region);
    const at = embedded.positionAt(offset - region.documentStart + prefixLength);
    return { css: true as const, embedded, stylesheet, at, base: region.documentStart - prefixLength,
      start: region.documentStart, end: region.documentEnd };
  }
  let cursor = 0;
  let masked = '';
  while (cursor < text.length) {
    const start = text.indexOf('<%', cursor);
    if (start < 0) {
      masked += text.slice(cursor);
      break;
    }
    const end = serverTagEnd(text, start) ?? text.length;
    masked += text.slice(cursor, start) + text.slice(start, end).replace(/[^\r\n]/g, ' ');
    cursor = end;
  }
  const embedded = TextDocument.create(document.uri.toString(), 'html', document.version, masked);
  return { css: false as const, embedded, html: htmlService.parseHTMLDocument(embedded),
    at: embedded.positionAt(offset), base: 0, start: 0, end: text.length };
}

type EditorContext = NonNullable<ReturnType<typeof context>>;
type ServiceRange = { start: { line: number; character: number }; end: { line: number; character: number } };

function mapRange(source: vscode.TextDocument, ctx: EditorContext, range: ServiceRange): vscode.Range | undefined {
  const start = ctx.base + ctx.embedded.offsetAt(range.start);
  const end = ctx.base + ctx.embedded.offsetAt(range.end);
  if (start < ctx.start || end > ctx.end || source.getText().slice(start, end) !==
      ctx.embedded.getText().slice(start - ctx.base, end - ctx.base)) {
    return undefined;
  }
  return new vscode.Range(source.positionAt(start), source.positionAt(end));
}

export class EmbeddedWebProvider implements vscode.CompletionItemProvider, vscode.HoverProvider,
  vscode.DefinitionProvider, vscode.ReferenceProvider {
  provideCompletionItems(document: vscode.TextDocument, position: vscode.Position) {
    const ctx = context(document, position);
    if (!ctx) {
      return undefined;
    }
    const result = ctx.css ? cssService.doComplete(ctx.embedded, ctx.at, ctx.stylesheet) :
      htmlService.doComplete(ctx.embedded, ctx.at, ctx.html);
    const items = result.items.flatMap(item => {
      const completion = new vscode.CompletionItem(item.label,
        item.kind === undefined ? undefined : item.kind - 1);
      completion.documentation = item.documentation && (typeof item.documentation === 'string'
        ? item.documentation : new vscode.MarkdownString(item.documentation.value));
      completion.sortText = item.sortText;
      completion.filterText = item.filterText;
      const edit = item.textEdit;
      if (edit && 'range' in edit) {
        const range = mapRange(document, ctx, edit.range);
        if (!range) {
          return [];
        }
        completion.range = range;
      }
      const insert = edit?.newText ?? item.insertText;
      if (insert !== undefined) {
        completion.insertText = item.insertTextFormat === 2 ? new vscode.SnippetString(insert) : insert;
      }
      return [completion];
    });
    return new vscode.CompletionList(items, result.isIncomplete);
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position) {
    const ctx = context(document, position);
    if (!ctx) {
      return undefined;
    }
    const result = ctx.css ? cssService.doHover(ctx.embedded, ctx.at, ctx.stylesheet) :
      htmlService.doHover(ctx.embedded, ctx.at, ctx.html);
    if (!result) {
      return undefined;
    }
    const contents = Array.isArray(result.contents) ? result.contents : [result.contents];
    return new vscode.Hover(contents.map(value => typeof value === 'string' ? new vscode.MarkdownString(value) :
      'language' in value ? new vscode.MarkdownString().appendCodeblock(value.value, value.language) :
      new vscode.MarkdownString(value.value)), result.range && mapRange(document, ctx, result.range));
  }

  provideDefinition(document: vscode.TextDocument, position: vscode.Position) {
    const ctx = context(document, position);
    if (!ctx?.css) {
      return undefined;
    }
    const result = cssService.findDefinition(ctx.embedded, ctx.at, ctx.stylesheet);
    const range = result && mapRange(document, ctx, result.range);
    return range ? new vscode.Location(document.uri, range) : undefined;
  }

  provideReferences(document: vscode.TextDocument, position: vscode.Position, reference: vscode.ReferenceContext) {
    const ctx = context(document, position);
    if (!ctx?.css) {
      return [];
    }
    const declaration = !reference.includeDeclaration && cssService.findDefinition(ctx.embedded, ctx.at, ctx.stylesheet);
    return cssService.findReferences(ctx.embedded, ctx.at, ctx.stylesheet).flatMap(result => {
      const range = mapRange(document, ctx, result.range);
      const declarationRange = declaration && mapRange(document, ctx, declaration.range);
      return range && !(declarationRange && range.isEqual(declarationRange))
        ? [new vscode.Location(document.uri, range)] : [];
    });
  }
}
