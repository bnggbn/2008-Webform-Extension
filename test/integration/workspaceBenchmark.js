const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

exports.generate = (workspace, count) => {
  fs.writeFileSync(path.join(workspace, 'common.js'), 'sharedHandler();');
  fs.writeFileSync(path.join(workspace, 'Common.master'), '<%@ Master %>\n<script>function sharedHandler() {}</script>');
  for (let i = 0; i < count; i++) {
    const size = [8, 64, 256][i % 3];
    fs.writeFileSync(path.join(workspace, i + '.aspx'), [
      '<%@ Page MasterPageFile="Common.master" %>',
      '<%@ Register TagPrefix="ui" TagName="Widget" Src="Widget.ascx" %>',
      '<ui:Widget runat="server" />',
      '<script src="' + i + '.js"></script>',
      '<script src="common.js"></script>',
      '<script>function local' + i + '() {} local' + i + '();</script>',
      '<div class="row"><%= this.Title %></div>\r\n'.repeat(size),
    ].join('\r\n'));
    fs.writeFileSync(path.join(workspace, i + '.js'), 'local' + i + '();');
    fs.writeFileSync(path.join(workspace, i + '.aspx.cs'), 'class Page' + i + ' {}');
    if (i % 10 === 0) {
      fs.writeFileSync(path.join(workspace, i + '.master'), '<%@ Master %>\n' + '<main></main>\n'.repeat(size));
      fs.writeFileSync(path.join(workspace, i + '.ascx'), '<%@ Control %>\n' + '<label>Title</label>\n'.repeat(size));
    }
  }
};

exports.run = async () => {
  const vscode = require('vscode');
  const root = vscode.workspace.workspaceFolders[0].uri;
  const metrics = {};
  const memory = () => Math.round(process.memoryUsage().heapUsed / 1048576);
  async function time(name, action) {
    const start = performance.now();
    const result = await action();
    metrics[name] = Math.round(performance.now() - start);
    return result;
  }
  const ext = vscode.extensions.getExtension('bnggbn.vscodefor08');
  metrics.alreadyActive = ext.isActive;
  await time('activate', () => ext.activate());
  await time('scan', () => vscode.commands.executeCommand('webformsHelper.refreshRelationships'));
  const open = name => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, name));
  const page = await open('0.aspx');
  const js = await open('0.js');
  const call = page.positionAt(page.getText().lastIndexOf('local0'));
  async function query(name, cmd, doc, pos) {
    const results = await time(name, () => vscode.commands.executeCommand(cmd, doc.uri, pos));
    assert.ok(results.some(item => (item.uri ?? item.targetUri).toString() === page.uri.toString()), name);
  }
  metrics.heapBefore = memory();
  await query('definition', 'vscode.executeDefinitionProvider', page, call);
  await query('references', 'vscode.executeReferenceProvider', page, call);
  for (let i = 0; i < 3; i++) await query('reverse' + i, 'vscode.executeDefinitionProvider', js, new vscode.Position(0, 1));
  const edit = new vscode.WorkspaceEdit();
  edit.insert(page.uri, page.positionAt(page.getText().length), '<script>let bad = ;</script>');
  await time('editDiagnostic', async () => {
    assert.ok(await vscode.workspace.applyEdit(edit));
    for (let i = 0; i < 100; i++) {
      if (vscode.languages.getDiagnostics(page.uri).some(item => item.source === 'webformsHelper' && item.message.includes('Expression expected'))) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Missing live diagnostic');
  });
  metrics.heapAfter = memory();
  metrics.heapSamplesMiB = [];
  for (let i = 0; i < 12; i++) {
    const matches = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', js.uri, new vscode.Position(0, 1));
    assert.ok(matches.some(item => (item.uri ?? item.targetUri).toString() === page.uri.toString()));
    if (i % 3 === 2) metrics.heapSamplesMiB.push(memory());
  }
  const common = await open('common.js');
  const shared = await time('sharedReverse', () => vscode.commands.executeCommand('vscode.executeDefinitionProvider', common.uri, new vscode.Position(0, 1)));
  const origin = await open('Common.master');
  assert.equal(shared.length, 1);
  const hit = shared[0];
  assert.equal((hit.targetUri ?? hit.uri).toString(), origin.uri.toString());
  assert.ok((hit.targetSelectionRange ?? hit.range).start.isEqual(origin.positionAt(origin.getText().indexOf('sharedHandler'))));
  console.log('BENCH ' + JSON.stringify(metrics));
};
