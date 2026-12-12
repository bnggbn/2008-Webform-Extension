const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async function () {
  const extension = vscode.extensions.getExtension('bnggbn.vscodefor08');
  assert.ok(extension);
  await extension.activate();
  await vscode.commands.executeCommand('webformsHelper.refreshRelationships');
  const root = vscode.workspace.workspaceFolders[0].uri;

  async function location(file, marker, adjustment = 0) {
    const uri = vscode.Uri.joinPath(root, file);
    const document = await vscode.workspace.openTextDocument(uri);
    const offset = document.getText().indexOf(marker);
    assert.ok(offset >= 0, marker);
    return { uri, position: document.positionAt(offset + adjustment) };
  }

  async function definition(file, query, targetFile, target, adjustment = 0) {
    const source = await location(file, query, adjustment);
    const expected = await location(targetFile, target);
    const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', source.uri, source.position);
    const actual = definitions.map(item => {
      const uri = item.targetUri ?? item.uri;
      const start = (item.targetSelectionRange ?? item.range).start;
      return [uri.toString(), start.line, start.character];
    });
    assert.deepEqual(actual, [[expected.uri.toString(), expected.position.line, expected.position.character]], query);
  }

  await definition('Default.aspx', 'same(); // inner', 'Default.aspx', 'same() { return 2');
  await definition('Default.aspx', 'same(); // outside', 'Default.aspx', 'same() { return 1');
  const inner = await location('Default.aspx', 'same(); // inner');
  const innerDeclaration = await location('Default.aspx', 'same() { return 2');
  const innerReferences = await vscode.commands.executeCommand('vscode.executeReferenceProvider', inner.uri, inner.position);
  assert.equal(innerReferences.length, 2);
  assert.ok(innerReferences.every(item => item.uri.toString() === inner.uri.toString()));
  assert.ok(innerReferences.some(item => item.range.start.isEqual(innerDeclaration.position)));
  assert.ok(innerReferences.some(item => item.range.start.isEqual(inner.position)));
  await definition('Default.aspx', 'external();', 'site.js', 'external() {');
  await definition('Default.aspx', 'pageFunction();', 'Default.aspx', 'pageFunction() {');
  await definition('Default.aspx', 'masterFunction();', 'Layout.master', 'masterFunction() {');
  await definition('Default.aspx', 'controlFunction();', 'Widget.ascx', 'controlFunction() {');
  await definition('site.js', 'pageFunction();', 'Default.aspx', 'pageFunction() {');
  const declared = await location('site.js', 'external()');
  const externalUse = await location('Default.aspx', 'external();');
  const externalRefs = await vscode.commands.executeCommand('vscode.executeReferenceProvider', declared.uri, declared.position);
  assert.ok(externalRefs.some(item => item.uri.toString() === externalUse.uri.toString() &&
    item.range.start.isEqual(externalUse.position)));
  await definition('Default.aspx', 'Layout.master', 'Layout.master', '<%@');
  await definition('Default.aspx', 'Widget.ascx', 'Widget.ascx', '<%@');
  await definition('Default.aspx', 'ui:Widget', 'Widget.ascx', '<%@');
  await definition('Default.aspx', 'Default.aspx.cs', 'Default.aspx.cs', 'partial');
  await definition('Default.aspx', 'site.css', 'site.css', '.sample');
  await definition('Default.aspx', '#intro', 'Default.aspx', 'intro">Introduction', 1);
  const anchor = await location('Default.aspx', 'intro">Introduction');
  const references = await vscode.commands.executeCommand('vscode.executeReferenceProvider', anchor.uri, anchor.position);
  assert.equal(references.length, 2);
  assert.ok(references.every(reference => reference.uri.toString() === anchor.uri.toString()));
  await definition('Default.aspx', '--brand);', 'Default.aspx', '--brand:');
  const ambiguous = await location('Shared.js', 'ambiguous');
  assert.deepEqual(await vscode.commands.executeCommand('vscode.executeDefinitionProvider',
    ambiguous.uri, ambiguous.position), []);
  const sharedReferences = await vscode.commands.executeCommand('vscode.executeReferenceProvider', ambiguous.uri, ambiguous.position);
  assert.ok(sharedReferences.every(item => !item.uri.path.endsWith('.aspx')));

  const tracked = await location('tracked.js', 'trackedHandler');
  const oldPage = vscode.Uri.joinPath(root, 'Added.aspx');
  const movedPage = vscode.Uri.joinPath(root, 'Renamed.aspx');
  const dynamicPage = '<script src="tracked.js"></script>\r\n<script>/*😀*/ function trackedHandler() {}</script>';
  async function waitForTracked(uri, line) {
    await waitFor(async () => {
      const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', tracked.uri, tracked.position);
      if (!uri) return locations.length === 0;
      const hit = locations[0];
      return locations.length === 1 && (hit.targetUri ?? hit.uri).toString() === uri.toString() &&
        (hit.targetSelectionRange ?? hit.range).start.isEqual(new vscode.Position(line, dynamicPage.split('\n')[1].indexOf('trackedHandler')));
    }, 'tracked.js definition after workspace change', 80, 100);
  }
  await vscode.workspace.fs.writeFile(oldPage, Buffer.from(dynamicPage));
  await waitForTracked(oldPage, 1);
  await vscode.workspace.fs.rename(oldPage, movedPage);
  await waitForTracked(movedPage, 1);
  await vscode.workspace.openTextDocument(movedPage);
  const insertLine = new vscode.WorkspaceEdit();
  insertLine.insert(movedPage, new vscode.Position(0, 0), '\n');
  assert.ok(await vscode.workspace.applyEdit(insertLine));
  await waitForTracked(movedPage, 2);
  const disconnect = new vscode.WorkspaceEdit();
  disconnect.replace(movedPage, new vscode.Range(1, 13, 1, 23), 'another.js');
  assert.ok(await vscode.workspace.applyEdit(disconnect));
  await waitForTracked(undefined);
  const movedDoc = await vscode.workspace.openTextDocument(movedPage);
  const reconnect = new vscode.WorkspaceEdit();
  reconnect.replace(movedPage, new vscode.Range(1, 13, 1, 23), 'tracked.js');
  assert.ok(await vscode.workspace.applyEdit(reconnect));
  assert.ok(await movedDoc.save());
  await waitForTracked(movedPage, 2);
  await vscode.workspace.fs.delete(movedPage);
  await waitForTracked(undefined);

  const inline = await location('Default.aspx', 'pageFunction();');
  const hover = await vscode.commands.executeCommand('vscode.executeHoverProvider', inline.uri, inline.position);
  assert.ok(hover.some(item => item.contents.some(content => content.value.includes('function pageFunction'))));
  const html = await location('Default.aspx', '<button', 4);
  const completions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', html.uri, html.position);
  assert.ok(completions.items.some(item => (item.label.label ?? item.label) === 'button'));
  const js = await location('Default.aspx', 'querySelector', 4);
  const jsCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', js.uri, js.position);
  assert.ok(jsCompletions.items.some(item => (item.label.label ?? item.label) === 'querySelector'));

  const realCSharp = process.env.WEBFORMS_TEST_REAL_CSHARP === '1';
  const symbols = realCSharp ? undefined : vscode.languages.registerDocumentSymbolProvider({ language: 'csharp', scheme: 'file' }, {
    provideDocumentSymbols(document) {
      if (document.fileName.endsWith('Application.aspx.cs') || document.fileName.endsWith('Application.aspx.designer.cs')) {
        const owner = new vscode.DocumentSymbol('AppPage', '', vscode.SymbolKind.Class,
          new vscode.Range(0, 0, 2, 1), new vscode.Range(0, 14, 0, 21));
        if (document.fileName.endsWith('designer.cs')) {
          owner.children = [new vscode.DocumentSymbol('Apply', '', vscode.SymbolKind.Field,
            new vscode.Range(1, 2, 1, 25), new vscode.Range(1, 19, 1, 24))];
        }
        return [owner];
      }
      const symbol = new vscode.DocumentSymbol('SitePage', '', vscode.SymbolKind.Class,
        new vscode.Range(0, 0, 4, 1), new vscode.Range(0, 14, 0, 22));
      symbol.children = [
        new vscode.DocumentSymbol('Save_Click()', '', vscode.SymbolKind.Method,
          new vscode.Range(1, 2, 1, 22), new vscode.Range(1, 7, 1, 17)),
        new vscode.DocumentSymbol('TitleText', '', vscode.SymbolKind.Field,
          new vscode.Range(2, 2, 2, 19), new vscode.Range(2, 9, 2, 18)),
        new vscode.DocumentSymbol('HeaderText()', '', vscode.SymbolKind.Method,
          new vscode.Range(3, 2, 3, 36), new vscode.Range(3, 9, 3, 19)),
      ];
      assert.equal(document.uri.fsPath, vscode.Uri.joinPath(root, 'Default.aspx.cs').fsPath);
      return [symbol];
    },
  });
  try {
    if (realCSharp) {
      const runtime = vscode.extensions.getExtension('ms-dotnettools.vscode-dotnet-runtime');
      const csharp = vscode.extensions.getExtension('ms-dotnettools.csharp');
      assert.ok(runtime && csharp);
      console.log('Testing C# ' + csharp.packageJSON.version + ' and .NET Runtime ' + runtime.packageJSON.version);
      await runtime.activate();
      await csharp.activate();
      const target = vscode.Uri.joinPath(root, 'Default.aspx.cs');
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(target));
      await waitFor(async () => {
        const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', target);
        return symbols?.length;
      }, 'Microsoft C# document symbols', 120, 500);
    }
    await definition('Default.aspx', 'Save_Click', 'Default.aspx.cs', 'Save_Click');
    await definition('Default.aspx', 'TitleText', 'Default.aspx.cs', 'TitleText');
    await definition('Default.aspx', 'HeaderText', 'Default.aspx.cs', 'HeaderText');
    await definition('Default.aspx.cs', 'this.Save', 'Default.aspx', 'Save"', 5);
    const alias = vscode.Uri.joinPath(root, 'SharedCode.aspx');
    await vscode.workspace.fs.writeFile(alias, Buffer.from(
      '<%@ Page CodeFile="Default.aspx.cs" Inherits="SitePage" %>\n<asp:Button runat="server" ID="Save" />'));
    await vscode.commands.executeCommand('webformsHelper.refreshRelationships');
    const control = await location('Default.aspx.cs', 'this.Save', 5);
    assert.deepEqual(await vscode.commands.executeCommand('vscode.executeDefinitionProvider', control.uri, control.position), []);
    await vscode.workspace.fs.delete(alias);
    await vscode.commands.executeCommand('webformsHelper.refreshRelationships');
    await definition('Default.aspx.cs', 'this.Save', 'Default.aspx', 'Save"', 5);
    await definition('Application.aspx.cs', 'this.Apply', 'Application.aspx.designer.cs', 'Apply;', 5);
    if (realCSharp) {
      if (!process.env.WEBFORMS_LOOSE_WEBSITE) {
        const part = await location('Members.aspx.cs', 'return OtherPart', 7);
        await waitFor(async () => (await vscode.commands.executeCommand('vscode.executeDefinitionProvider',
          part.uri, part.position)).length > 0, 'Roslyn project binding across the partial class', 120, 500);
        await definition('Members.aspx.cs', 'return OtherPart', 'MembersPart.cs', 'OtherPart;', 7);
        await definition('Members.aspx.cs', 'return Inherited', 'Parent.cs', 'Inherited;', 7);
      }
      for (const name of ['Inherited', 'OtherPart', 'Choose', 'NeedsArgument']) {
        const expression = await location('Members.aspx', name);
        assert.deepEqual(await vscode.commands.executeCommand('vscode.executeDefinitionProvider',
          expression.uri, expression.position), [], name + ' must not resolve to an unverified declaration');
      }
    }
  } finally {
    symbols?.dispose();
  }

  const page = vscode.Uri.joinPath(root, 'Default.aspx');
  const document = await vscode.workspace.openTextDocument(page);
  assert.deepEqual(vscode.languages.getDiagnostics(page).filter(item => item.source === 'webformsHelper'), []);
  const marker = 'const broken = ;';
  const last = document.positionAt(document.getText().length);
  const edit = new vscode.WorkspaceEdit();
  edit.insert(page, last, '\n<script>' + marker + '</script>');
  assert.ok(await vscode.workspace.applyEdit(edit));
  const invalidStart = document.getText().indexOf(marker);
  const hasParseError = () => vscode.languages.getDiagnostics(page).some(diagnostic =>
    diagnostic.source === 'webformsHelper' && diagnostic.range.start.line === document.positionAt(invalidStart).line);
  await waitFor(hasParseError);
  const fix = new vscode.WorkspaceEdit();
  fix.replace(page, new vscode.Range(document.positionAt(invalidStart),
    document.positionAt(invalidStart + marker.length)), 'const fixed = 1;');
  assert.ok(await vscode.workspace.applyEdit(fix));
  await waitFor(() => !hasParseError());
  await require('./scopes').checkScopes();
  console.log(`WebForms editor checks passed in VS Code ${vscode.version} (Extension Host Node ${process.versions.node})`);
};

async function waitFor(condition, description = 'updated diagnostics', attempts = 50, interval = 50) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (await condition()) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  assert.fail(`Timed out waiting for ${description}`);
}
