import * as vscode from 'vscode';
import { parseAspxEmbeddedRegions } from '../parser/embedded/embeddedRegionParser';
import { readAttribute, readAttributes } from '../parser/embedded/htmlOpenTagParser';
import { resolveMarkupResource } from '../resolver/markupResourceResolver';

export class WebFormsResourceDefinitionProvider implements vscode.DefinitionProvider, vscode.ReferenceProvider {
  async provideDefinition(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Location | undefined> {
    const text = document.getText();
    const offset = document.offsetAt(position);
    const controls = new Map<string, string>();
    let resource: string | undefined;
    let control: string | undefined;
    parseAspxEmbeddedRegions(text, {
      directive(kind, attributes) {
        for (const attribute of attributes) {
          const name = attribute.name.toLowerCase();
          const extension = name === 'masterpagefile' ? /\.master$/i :
            name === 'src' && kind === 'register' ? /\.ascx$/i :
            name === 'codefile' || name === 'codebehind' ? /\.cs$/i : undefined;
          if (extension && offset >= attribute.valueStart && offset < attribute.valueStart + attribute.value.length) {
            resource = resolveMarkupResource(document.fileName, attribute.value, extension);
          }
        }
        if (kind === 'register') {
          const value = (key: string) => attributes.find(attribute => attribute.name.toLowerCase() === key)?.value;
          const prefix = value('tagprefix');
          const name = value('tagname');
          const src = value('src');
          if (prefix && name && src) {
            controls.set((prefix + ':' + name).toLowerCase(), src);
          }
        }
      },
      tag(tag) {
        if (offset <= tag.start || offset >= tag.end) {
          return;
        }
        if (offset > tag.start && offset < tag.start + 1 + tag.name.length) {
          control = tag.name.toLowerCase();
        }
        const name = tag.name.toLowerCase();
        if (name === 'script' || (name === 'link' && readAttribute(tag.raw, 'rel')?.toLowerCase() === 'stylesheet')) {
          const key = name === 'script' ? 'src' : 'href';
          const link = readAttributes(tag.raw).find(attribute => attribute.name.toLowerCase() === key);
          if (link && offset >= tag.start + link.valueStart &&
              offset < tag.start + link.valueStart + link.value.length) {
            resource = resolveMarkupResource(document.fileName, link.value, name === 'script' ? /\.js$/i : /\.css$/i);
          }
        }
      },
    });
    if (!resource && control) {
      resource = resolveMarkupResource(document.fileName, controls.get(control), /\.ascx$/i);
    }
    if (resource) {
      const uri = vscode.Uri.file(resource);
      try {
        if ((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.File) {
          return new vscode.Location(uri, new vscode.Position(0, 0));
        }
      } catch (error) {
        if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') {
          throw error;
        }
      }
    }
    return this.findLocalId(document, position).find(location => location.declaration)?.location;
  }

  provideReferences(document: vscode.TextDocument, position: vscode.Position, context: vscode.ReferenceContext) {
    return this.findLocalId(document, position)
      .filter(item => context.includeDeclaration || !item.declaration).map(item => item.location);
  }

  private findLocalId(document: vscode.TextDocument, position: vscode.Position) {
    const offset = document.offsetAt(position);
    const ids: Array<{ name: string; start: number; declaration: boolean }> = [];
    parseAspxEmbeddedRegions(document.getText(), {
      tag(tag) {
        if (tag.name.includes(':') || readAttribute(tag.raw, 'runat')?.toLowerCase() === 'server') {
          return;
        }
        for (const attribute of readAttributes(tag.raw)) {
          const key = attribute.name.toLowerCase();
          const fragment = key === 'href' && attribute.value.startsWith('#');
          const label = tag.name.toLowerCase() === 'label' && key === 'for';
          if (key !== 'id' && !fragment && !label) {
            continue;
          }
          const name = fragment ? attribute.value.slice(1) : attribute.value;
          if (!/^[\w:.-]+$/.test(name)) {
            continue;
          }
          ids.push({ name, start: tag.start + attribute.valueStart + Number(fragment), declaration: key === 'id' });
        }
      },
    });
    const active = ids.find(item => offset >= item.start && offset < item.start + item.name.length);
    if (!active) {
      return [];
    }
    const matches = ids.filter(item => item.name === active.name);
    if (matches.filter(item => item.declaration).length !== 1) {
      return [];
    }
    return matches.map(item => ({
      declaration: item.declaration,
      location: new vscode.Location(document.uri,
        new vscode.Range(document.positionAt(item.start), document.positionAt(item.start + item.name.length))),
    }));
  }
}
