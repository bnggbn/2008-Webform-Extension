const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');
const textmate = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');

exports.checkScopes = async function () {
  const wasm = await fs.readFile(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  const extension = vscode.extensions.getExtension('bnggbn.vscodefor08');
  const locations = new Map([['text.html.webforms', path.join(extension.extensionPath, 'syntaxes/webforms-aspx.tmLanguage.json')]]);
  for (const id of ['vscode.html', 'vscode.css', 'vscode.javascript', 'vscode.csharp']) {
    const extension = vscode.extensions.getExtension(id);
    assert.ok(extension, id);
    for (const grammar of extension.packageJSON.contributes.grammars) {
      locations.set(grammar.scopeName, path.join(extension.extensionPath, grammar.path));
    }
  }
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
      createOnigString: text => new oniguruma.OnigString(text),
    }),
    loadGrammar: async scope => {
      const file = locations.get(scope);
      return file ? textmate.parseRawGrammar(await fs.readFile(file, 'utf8'), file) : null;
    },
  });
  const grammar = await registry.loadGrammar('text.html.webforms');
  let state = textmate.INITIAL;
  function at(line, marker) {
    const result = grammar.tokenizeLine(line, state);
    assert.equal(result.stoppedEarly, false, line);
    state = result.ruleStack;
    const offset = line.indexOf(marker);
    const token = result.tokens.find(item => item.startIndex <= offset && offset < item.endIndex);
    assert.ok(token, marker);
    return token.scopes;
  }

  assert.ok(at('<%@ Register TagPrefix="ui" TagName="Widget" Src="Widget.ascx" %>', 'Register')
    .includes('keyword.other.directive.asp'));
  assert.ok(at('<ui:Widget runat="server" />', 'ui:Widget').some(scope => scope.startsWith('entity.name.tag')));
  assert.ok(at('<%-- a comment', 'a comment').includes('comment.block.asp'));
  assert.ok(at('end --%><script data-tag="<%= F("x>y") %>">', 'script').includes('entity.name.tag.script.html'));
  assert.ok(at('let x = "<%= Member %>";', 'Member').includes('source.cs'));
  assert.ok(at('let r = /<%= Pattern %>/;', 'Pattern').includes('string.regexp.js'));
  const javascript = at('function after() {}', 'function');
  assert.ok(javascript.includes('source.js.embedded.html') &&
    javascript.some(scope => scope.startsWith('storage.')), javascript.join(', '));
  const css = at('</script><style>.test { color: red }</style>', 'color');
  assert.ok(css.includes('source.css.embedded.html') &&
    css.some(scope => scope.includes('property-name')), css.join(', '));
  assert.ok(at('<button onclick="invoke()">OK</button>', 'invoke').includes('source.js.embedded.html'));
  const server = at('<script runat="server">protected void Load() { }</script>', 'protected');
  assert.ok(server.includes('meta.embedded.block.asp') &&
    server.some(scope => scope.endsWith('.cs')), server.join(', '));
  assert.ok(at('<script data-v="<%= F("a>b") %>" runat="server">protected int x;</script>', 'protected')
    .includes('meta.embedded.block.asp'));
  assert.ok(at('<script data-v="fake runat=\'server\'">function client(){}</script>', 'function')
    .includes('source.js.embedded.html'));
  const template = at('<script>let s = `<%= Member %>\x24{1}`;</script>', 'Member');
  assert.ok(template.includes('source.cs'), template.join(', '));
  const html = at('<div>text</div>', 'text');
  assert.ok(!html.some(scope => scope.startsWith('source.')), html.join(', '));
  const clean = state;
  function recovered(line, marker, scope) {
    assert.ok(at(line, marker).includes(scope), marker);
    assert.ok(state.equals(clean), 'scope escaped into next line: ' + line);
  }
  at('<script>', 'script');
  assert.ok(at('let quotient = value / <%= Divisor %>;', 'Divisor').includes('source.cs'));
  assert.ok(at(String.raw`const pattern = /a\/<%= Tail %>/g;`, 'Tail').includes('string.regexp.js'));
  const escaped = at(String.raw`const quoted = "<%= Member %> before \" after";`, 'after');
  assert.ok(escaped.some(scope => scope.startsWith('string.quoted.double')), escaped.join(', '));
  assert.ok(at('function valid() {}', 'function').some(scope => scope.startsWith('storage.')));
  recovered('</script>', 'script', 'entity.name.tag.script.html');
  assert.ok(at('<%-- %> <script>😀', 'script').includes('comment.block.asp'));
  recovered('--%><div>after</div>', 'after', 'text.html.webforms');
  assert.ok(at('<!-- <script>unfinished', 'script').some(scope => scope.startsWith('comment.')));
  recovered('--><div>after</div>', 'after', 'text.html.webforms');
  at('<ui:Widget Title="<%= Format(', 'Format');
  assert.ok(at('  "內層😀", "x>y") %>" />', '內層').includes('source.cs'));
  assert.ok(state.equals(clean));
  recovered('<style>.a{color:<%= Shade %>}</style>', 'Shade', 'source.cs');
  at('<script>const value = <%= Unfinished', 'Unfinished');
  recovered('</script>', 'script', 'entity.name.tag.script.html');
  for (let index = 0; index < 1000; index++) {
    recovered('<ui:Row ID="R' + index + '" runat="server" />', 'ui:Row', 'entity.name.tag.html');
  }
  registry.dispose();
};
