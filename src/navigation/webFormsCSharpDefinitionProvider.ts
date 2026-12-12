import * as vscode from 'vscode';
import { parseAspxEmbeddedRegions } from '../parser/embedded/embeddedRegionParser';
import { readAttribute, readAttributes, serverTagEnd } from '../parser/embedded/htmlOpenTagParser';
import { parseDirectiveInfo } from '../parser/directiveParser';
import { scanCode } from '../diagnostics/compatibility/compatibilityCore';
import { WorkspaceScanner } from '../scanner/workspaceScanner';
import { resolveMarkupResource } from '../resolver/markupResourceResolver';

export class WebFormsCSharpDefinitionProvider implements vscode.DefinitionProvider {
  constructor(private readonly scanner: WorkspaceScanner) {}

  async provideDefinition(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Location | undefined> {
    if (document.languageId === 'csharp') {
      return this.findControl(document, position);
    }
    const text = document.getText();
    const offset = document.offsetAt(position);
    let member: string | undefined;
    let method = false;
    let invocation = false;
    parseAspxEmbeddedRegions(text, { tag: tag => {
      if (offset < tag.start || offset >= tag.end || readAttribute(tag.raw, 'runat')?.toLowerCase() !== 'server') {
        return;
      }
      const attribute = readAttributes(tag.raw).find(item => {
        const start = tag.start + item.valueStart;
        return offset >= start && offset < start + item.value.length;
      });
      if (attribute && /^(?:OnServer[A-Za-z]+|On(?!Client)[A-Za-z]+)$/i.test(attribute.name) &&
          (tag.name.includes(':') || /^OnServer/i.test(attribute.name)) &&
          /^[A-Za-z_]\w*$/.test(attribute.value)) {
        member = attribute.value;
        method = true;
      }
    } });
    if (!member) {
      const expression = findDirectExpression(text, offset);
      member = expression?.name;
      method = expression?.method ?? false;
      invocation = method;
    }
    if (!member) {
      return undefined;
    }
    const directive = parseDirectiveInfo(text, document.fileName);
    const code = resolveMarkupResource(document.fileName, directive.codeFile, /\.cs$/i);
    if (!code || !directive.inherits) {
      return undefined;
    }
    const uri = vscode.Uri.file(code);
    if (!await isFile(uri)) return undefined;
    const codeDocument = await vscode.workspace.openTextDocument(uri);
    const matches = (await findClasses(uri, directive.inherits)).flatMap(symbol =>
      symbol.children.filter(child => codeDocument.getText(child.selectionRange) === member &&
        (method ? child.kind === vscode.SymbolKind.Method :
          child.kind === vscode.SymbolKind.Field || child.kind === vscode.SymbolKind.Property))
    );
    if (matches.length !== 1) return undefined;
    const match = matches[0];
    if (invocation && !/^\s*\(\s*\)/.test(codeDocument.getText(new vscode.Range(match.selectionRange.end, match.range.end)))) {
      return undefined;
    }
    return new vscode.Location(uri, match.selectionRange);
  }

  private async findControl(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Location | undefined> {
    const entry = this.scanner.getEntryForFile(document.fileName);
    const range = document.getWordRangeAtPosition(position, /[A-Za-z_]\w*/);
    if (!entry?.inherits || !range || entry.codeBehindPath?.toLowerCase() !== document.fileName.toLowerCase()) {
      return undefined;
    }
    const text = document.getText();
    const offset = document.offsetAt(range.start);
    const name = document.getText(range);
    let explicitMember = false;
    scanCode(text.slice(0, offset), index => {
      if (text.startsWith('this', index) && !/[\w@.]/.test(text[index - 1] ?? '') &&
          /^this\s*\.\s*$/.test(text.slice(index, offset))) {
        explicitMember = true;
      }
    });
    if (!explicitMember) {
      return undefined;
    }
    const classes = await findClasses(document.uri, entry.inherits);
    const owner = classes.find(symbol => symbol.range.contains(position));
    if (!owner || owner.children.some(child => document.getText(child.selectionRange) === name ||
        child.kind === vscode.SymbolKind.Class && child.range.contains(position))) {
      return undefined;
    }
    if (entry.codeBehindDirective) {
      if (!entry.designerPath) {
        return undefined;
      }
      const designer = vscode.Uri.file(entry.designerPath);
      if (!await isFile(designer)) return undefined;
      const designerDocument = await vscode.workspace.openTextDocument(designer);
      const fields = (await findClasses(designer, entry.inherits)).flatMap(symbol =>
        symbol.children.filter(child => child.kind === vscode.SymbolKind.Field && designerDocument.getText(child.selectionRange) === name));
      return fields.length === 1 ? new vscode.Location(designer, fields[0].selectionRange) : undefined;
    }
    if (!entry.codeFile) {
      return undefined;
    }
    const markup = await vscode.workspace.openTextDocument(vscode.Uri.file(entry.markupPath));
    const matches: vscode.Range[] = [];
    let hasTemplates = false;
    parseAspxEmbeddedRegions(markup.getText(), { tag: tag => {
      hasTemplates ||= /template$/i.test(tag.name);
      if (readAttribute(tag.raw, 'runat')?.toLowerCase() !== 'server') {
        return;
      }
      const id = readAttributes(tag.raw).find(attribute => attribute.name.toLowerCase() === 'id' && attribute.value === name);
      if (id) {
        const start = tag.start + id.valueStart;
        matches.push(new vscode.Range(markup.positionAt(start), markup.positionAt(start + name.length)));
      }
    } });
    return matches.length === 1 && !hasTemplates ? new vscode.Location(markup.uri, matches[0]) : undefined;
  }
}

async function isFile(uri: vscode.Uri): Promise<boolean> {
  try {
    return Boolean((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.File);
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return false;
    throw error;
  }
}

function findDirectExpression(text: string, offset: number) {
  let start = 0;
  while ((start = text.indexOf('<%', start)) >= 0 && start <= offset) {
    const end = serverTagEnd(text, start);
    if (end === undefined) {
      return undefined;
    }
    if (offset < end) {
      const match = /^(<%\s*[=:]\s*(?:this\.)?)([A-Za-z_]\w*)\s*(\(\s*\))?\s*%>$/.exec(text.slice(start, end));
      if (match) {
        const nameStart = start + match[1].length;
        if (offset >= nameStart && offset < nameStart + match[2].length) {
          return { name: match[2], method: Boolean(match[3]) };
        }
      }
      return undefined;
    }
    start = end;
  }
  return undefined;
}

async function findClasses(uri: vscode.Uri, inherits: string): Promise<vscode.DocumentSymbol[]> {
  const symbols = await vscode.commands.executeCommand<(vscode.DocumentSymbol | vscode.SymbolInformation)[]>(
    'vscode.executeDocumentSymbolProvider', uri
  );
  const result: vscode.DocumentSymbol[] = [];
  function visit(items: readonly (vscode.DocumentSymbol | vscode.SymbolInformation)[], prefix: string): void {
    for (const item of items) {
      if (!('children' in item)) {
        continue;
      }
      const name = prefix + item.name;
      if (item.kind === vscode.SymbolKind.Class && name === inherits) {
        result.push(item);
      } else if (item.kind === vscode.SymbolKind.Namespace || item.kind === vscode.SymbolKind.Module) {
        visit(item.children, name + '.');
      }
    }
  }
  visit(symbols ?? [], '');
  return result;
}
