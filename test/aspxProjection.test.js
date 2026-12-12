const test = require('node:test');
const assert = require('node:assert/strict');
const {
  projectAspxEmbeddedRegions,
  toDocumentOffset,
} = require('../dist/projection/aspxEmbeddedProjection.js');
const {
  collectProjectedJavaScriptDiagnostics,
} = require('../dist/services/embedded/javascript/aspxJavaScriptValidation.js');
const {
  collectProjectedCssDiagnostics,
} = require('../dist/services/embedded/css/aspxCssValidation.js');
const {
  collectProjectedJavaScriptSymbols,
} = require('../dist/services/embedded/javascript/aspxJavaScriptSymbols.js');
const {
  collectProjectedAspxServerTagDiagnostics,
} = require('../dist/projection/aspxServerTagValidation.js');

test('projects script and style regions with ASP.NET tags masked in memory', () => {
  const documentText = [
    '<script>',
    'var x = <%= GetValue() %>;',
    '<% if (condition) { %>',
    '  doSomething();',
    '<% } %>',
    '</script>',
    '<style>',
    '.box { color: <%= GetColor() %>; }',
    '</style>',
  ].join('\n');

  const regions = projectAspxEmbeddedRegions(documentText);
  assert.equal(regions.length, 2);

  const scriptRegion = regions[0];
  assert.equal(scriptRegion.language, 'javascript');
  assert.equal(scriptRegion.source, 'tag-body');
  assert.equal(scriptRegion.originalText.length, scriptRegion.projectedText.length);
  assert.equal(scriptRegion.hasServerTags, true);
  assert.equal(scriptRegion.projectedText.includes('<%'), false);
  assert.match(scriptRegion.projectedText, /var x = null\s*;/);
  assert.match(scriptRegion.projectedText, /doSomething\(\);/);

  const cssRegion = regions[1];
  assert.equal(cssRegion.language, 'css');
  assert.equal(cssRegion.source, 'tag-body');
  assert.equal(cssRegion.originalText.length, cssRegion.projectedText.length);
  assert.equal(cssRegion.hasServerTags, true);
  assert.equal(cssRegion.projectedText.includes('<%'), false);
  assert.match(cssRegion.projectedText, /color:\s*inherit\s*;/);
});

test('skips server-side script tags and keeps document offsets stable', () => {
  const documentText = [
    '<script runat="server">',
    'protected void Page_Load(object sender, EventArgs e) { }',
    '</script>',
    '<script type="text/javascript">',
    'var state = <%= GetState() %>;',
    '</script>',
  ].join('\n');

  const regions = projectAspxEmbeddedRegions(documentText);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].language, 'javascript');

  const projectedOffset = regions[0].projectedText.indexOf('null');
  assert.notEqual(projectedOffset, -1);
  assert.equal(documentText.slice(toDocumentOffset(regions[0], projectedOffset), toDocumentOffset(regions[0], projectedOffset) + 2), '<%');
});

test('recognizes legacy script language attribute and avoids false parse errors after projection', () => {
  const documentText = [
    '<script language="JavaScript">',
    '  <% if (condition) { %>',
    '    doSomething();',
    '  <% } %>',
    '</script>',
  ].join('\n');

  const regions = projectAspxEmbeddedRegions(documentText);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].language, 'javascript');

  const diagnostics = collectProjectedJavaScriptDiagnostics(documentText);
  assert.deepEqual(diagnostics, []);
});

test('reports real JavaScript syntax errors after projection and maps them back to the document', () => {
  const documentText = [
    '<script language="JavaScript">',
    '  <% if (condition) { %>',
    '    brokenCall(;',
    '  <% } %>',
    '</script>',
  ].join('\n');

  const diagnostics = collectProjectedJavaScriptDiagnostics(documentText);
  assert.equal(diagnostics.length > 0, true);
  assert.match(diagnostics[0].message, /Expression expected|'\)' expected|Argument expression expected/);
  assert.equal(documentText[diagnostics[0].start], ';');
});

test('projects event and style attributes that contain ASP.NET server tags', () => {
  const documentText = [
    '<%if (Kind == 2) { %>',
    '  <span class="right">',
    '    <img',
    '      src="./Images/<%=getStyle()%>/superm.jpg"',
    '      style=\'cursor:pointer;color:<%=GetColor()%>;display:none\'',
    '      onclick="if(totalLenSMCheck()){var p2=\'<%=Request.Url.Scheme+\"://\"+Request.Url.Authority %>ajas.aspx\';doSomething(p2);}"',
    '    />',
    '  </span>',
    '<% } %>',
  ].join('\n');

  const regions = projectAspxEmbeddedRegions(documentText);
  assert.equal(regions.length, 2);

  const styleRegion = regions.find(region => region.attributeName === 'style');
  assert.ok(styleRegion);
  assert.equal(styleRegion.language, 'css');
  assert.equal(styleRegion.source, 'attribute');
  assert.equal(styleRegion.projectedText.includes('<%'), false);
  assert.match(styleRegion.projectedText, /color:\s*inherit\s*;/);

  const onclickRegion = regions.find(region => region.attributeName === 'onclick');
  assert.ok(onclickRegion);
  assert.equal(onclickRegion.language, 'javascript');
  assert.equal(onclickRegion.source, 'attribute');
  assert.equal(onclickRegion.projectedText.includes('<%'), false);
  assert.match(onclickRegion.projectedText, /var p2='null\s*ajas\.aspx';/);

  const projectedOffset = onclickRegion.projectedText.indexOf('null');
  assert.notEqual(projectedOffset, -1);
  assert.equal(
    documentText.slice(toDocumentOffset(onclickRegion, projectedOffset), toDocumentOffset(onclickRegion, projectedOffset) + 2),
    '<%'
  );
});

test('avoids false CSS parse errors after projection for style blocks and style attributes', () => {
  const documentText = [
    '<style>',
    '.box { color: <%= GetColor() %>; }',
    '</style>',
    '<div style="background:<%= GetBackground() %>;display:none"></div>',
    '<tr style="<%=getskutypeControler()%>"></tr>',
  ].join('\n');

  const diagnostics = collectProjectedCssDiagnostics(documentText);
  assert.deepEqual(diagnostics, []);
});

test('reports real CSS syntax errors after projection and maps them back to the document', () => {
  const documentText = [
    '<style>',
    '.box { color: <%= GetColor() %>; width red; }',
    '</style>',
    '<div style="width:<%= GetWidth() %>;height:"></div>',
  ].join('\n');

  const diagnostics = collectProjectedCssDiagnostics(documentText);
  assert.equal(diagnostics.length >= 2, true);
  assert.equal(['colon expected', 'property value expected'].includes(diagnostics[0].message), true);
  assert.equal(['r', '"', ';'].includes(documentText[diagnostics[0].start]), true);
});

test('collects local JavaScript symbols from projected script regions', () => {
  const documentText = [
    '<script>',
    'function supermarketControl() {',
    '  var state = 1;',
    '  function nestedHelper() {',
    '    var innerValue = 2;',
    '  }',
    '}',
    '<% if (condition) { %>',
    'function recalulateWC() {',
    '  var visible = true;',
    '}',
    '<% } %>',
    '</script>',
  ].join('\n');

  const symbols = collectProjectedJavaScriptSymbols(documentText);
  assert.equal(symbols.length >= 2, true);
  assert.equal(symbols.some(symbol => symbol.name === 'supermarketControl' && symbol.kind === 'function'), true);
  assert.equal(symbols.some(symbol => symbol.name === 'recalulateWC' && symbol.kind === 'function'), true);

  const supermarket = symbols.find(symbol => symbol.name === 'supermarketControl');
  assert.ok(supermarket);
  assert.equal(supermarket.children.some(child => child.name === 'state' && child.kind === 'variable'), true);
  assert.equal(supermarket.children.some(child => child.name === 'nestedHelper' && child.kind === 'function'), true);
});

test('handles mixed inline and multiline ASP blocks inside script without leaking tokens', () => {
  const documentText = [
    '<script>',
    'var id = "<%=ExtendJavascriptContent%>";',
    'var cid = "<% =transEsstType.ClientID%>";',
    '<%//comment',
    ' if (!isMask() ){  %>',
    'var target = "<%=SendNameTxt.ClientID%>";',
    '<% }else{   // fallback',
    '              %>',
    'var z = 1;',
    '<%} %>',
    '</script>',
  ].join('\n');

  const regions = projectAspxEmbeddedRegions(documentText);
  assert.equal(regions.length, 1);
  assert.equal(regions[0].language, 'javascript');
  assert.equal(regions[0].source, 'tag-body');
  assert.equal(regions[0].hasServerTags, true);
  assert.equal(regions[0].projectedText.includes('<%'), false);
  assert.equal(regions[0].projectedText.includes('%>'), false);
  assert.match(regions[0].projectedText, /var id = "null\s*";/);
  assert.match(regions[0].projectedText, /var cid = "null\s*";/);
  assert.match(regions[0].projectedText, /var target = "null\s*";/);

  const diagnostics = collectProjectedJavaScriptDiagnostics(documentText);
  assert.deepEqual(diagnostics, []);
});

test('projects same-line body style and onkeydown attributes with ASP and keeps diagnostics stable', () => {
  const documentText = [
    '<body style="background-color:<%=GetColor()%>;padding:0px;" onkeydown="ttclose(event);<%=GetKeyHook()%>">',
    '<span style="display:none"></span>',
    '</body>',
  ].join('\n');

  const regions = projectAspxEmbeddedRegions(documentText);
  const styleRegion = regions.find(region => region.attributeName === 'style');
  const keydownRegion = regions.find(region => region.attributeName === 'onkeydown');

  assert.ok(styleRegion);
  assert.equal(styleRegion.language, 'css');
  assert.equal(styleRegion.projectedText.includes('<%'), false);
  assert.equal(styleRegion.projectedText.includes('%>'), false);
  assert.match(styleRegion.projectedText, /background-color:\s*inherit\s*;/);

  assert.ok(keydownRegion);
  assert.equal(keydownRegion.language, 'javascript');
  assert.equal(keydownRegion.projectedText.includes('<%'), false);
  assert.equal(keydownRegion.projectedText.includes('%>'), false);
  assert.match(keydownRegion.projectedText, /ttclose\(event\);\s*null/);

  const jsDiagnostics = collectProjectedJavaScriptDiagnostics(documentText);
  const cssDiagnostics = collectProjectedCssDiagnostics(documentText);
  assert.deepEqual(jsDiagnostics, []);
  assert.deepEqual(cssDiagnostics, []);
});

test('reports unclosed ASP server tags in embedded regions', () => {
  const documentText = [
    '<script>',
    'var x = "<%=GetValue()";',
    '</script>',
    '<style>',
    '.box { color: <%--broken comment; }',
    '</style>',
  ].join('\n');

  const diagnostics = collectProjectedAspxServerTagDiagnostics(documentText);
  assert.equal(diagnostics.length, 2);
  assert.match(diagnostics[0].message, /'%>' expected/);
  assert.match(diagnostics[1].message, /'--%>' expected/);
});

test('does not report ASP server tag diagnostics when tags are balanced', () => {
  const documentText = [
    '<script>',
    'var x = "<%=GetValue()%>";',
    '<% if (ok) { %>',
    'run();',
    '<% } %>',
    '</script>',
    '<div style="color:<%=GetColor()%>;" onclick="go(\'<%=GetId()%>\');"></div>',
  ].join('\n');

  const diagnostics = collectProjectedAspxServerTagDiagnostics(documentText);
  assert.deepEqual(diagnostics, []);
});

test('projects a quoted script opening tag, skips fake tags, and preserves UTF-16 and CRLF', () => {
  const text = [
    '<%-- <script>fake();</script> %> --%>',
    '<!-- <style>fake</style> -->',
    '<script data-note="<%= Render("x>y") %>">',
    'const x = <%= Render("😀")',
    ' %>; actual();',
    '</script>',
  ].join('\r\n');
  const [region, ...extra] = projectAspxEmbeddedRegions(text);
  assert.deepEqual(extra, []);
  assert.equal(region.originalText.length, region.projectedText.length);
  assert.equal(region.originalText.indexOf('\r\n'), region.projectedText.indexOf('\r\n'));
  assert.equal(region.originalText.lastIndexOf('\r\n'), region.projectedText.lastIndexOf('\r\n'));
  assert.equal(toDocumentOffset(region, region.projectedText.indexOf('actual')), text.indexOf('actual'));
  assert.deepEqual(collectProjectedJavaScriptDiagnostics(text), []);
});

test('does not inject server expression line breaks into strings, templates or regex literals', () => {
  const text = [
    '<script>',
    'const string = "<%=',
    '  Render("😀") %>";',
    'const pattern = /^<%=',
    '  Render("x") %>\\/suffix$/;',
    'const template = `<%=',
    '  Render("y") %>${1}`;',
    '</script>',
    '<style>.box { content: "<%=',
    '  Render("z") %>"; }</style>',
  ].join('\r\n');
  assert.deepEqual(collectProjectedJavaScriptDiagnostics(text), []);
  assert.deepEqual(collectProjectedCssDiagnostics(text), []);
  for (const region of projectAspxEmbeddedRegions(text)) {
    assert.equal(region.projectedText.length, region.originalText.length);
  }
});

test('checks plain JS and parses modern CSS rules around WebForms expressions', () => {
  assert.ok(collectProjectedJavaScriptDiagnostics('<script>const broken = ;</script>').length);
  assert.deepEqual(collectProjectedCssDiagnostics(
    '<style>@media (width > 600px) { .a { color: <%= GetColor() %>; width: min(10vw, 2rem) } }</style>'
  ), []);
});

test('binds references to their lexical declarations across script blocks', () => {
  const { withJavaScriptProject } = require('../dist/services/embedded/javascript/javaScriptProject');
  const text = [
    '<script>function same() {} function f(same) { same(); }</script>',
    '<script>same();</script>',
  ].join('\n');
  const source = { path: '/x.aspx', text, markup: true };
  const references = offset => withJavaScriptProject([source], source.path, offset, (service, file, at, map) =>
    service.findReferences(file, at).flatMap(symbol => symbol.references)
      .map(reference => map(reference.fileName, reference.textSpan).start)
      .sort((a, b) => a - b));
  assert.deepEqual(references(text.indexOf('same();')), [text.indexOf('same)') , text.indexOf('same();')]);
  assert.deepEqual(references(text.lastIndexOf('same();')), [text.indexOf('same()'), text.lastIndexOf('same();')]);
});

test('reports an incomplete markup server expression outside script or style', () => {
  const text = '<span title="<%= GetTitle()';
  const [diagnostic] = collectProjectedAspxServerTagDiagnostics(text);
  assert.equal(diagnostic.start, text.indexOf('<%'));
  assert.match(diagnostic.message, /'%>' expected/);
});

test('maps shadowed parameter and variable declarations and offers scoped completions', () => {
  const { withJavaScriptProject } = require('../dist/services/embedded/javascript/javaScriptProject');
  const text = [
    '<script>var value; function use(value) { let localValue = value; return localValue; }</script>',
    '<script>/*😀*/ value;</script>',
  ].join('\r\n');
  const source = { path: '/scoped.aspx', text, markup: true };
  function definition(at) {
    return withJavaScriptProject([source], source.path, at, (service, file, pos, map) =>
      service.getDefinitionAtPosition(file, pos).map(item => map(item.fileName, item.textSpan).start));
  }
  assert.deepEqual(definition(text.indexOf('= value') + 2), [text.indexOf('(value') + 1]);
  assert.deepEqual(definition(text.indexOf('return local') + 7), [text.indexOf('let local') + 4]);
  assert.deepEqual(definition(text.lastIndexOf('value')), [text.indexOf('var value') + 4]);
  const localReferences = withJavaScriptProject([source], source.path, text.indexOf('let local') + 4,
    (service, file, pos, map) => service.findReferences(file, pos).flatMap(item => item.references)
      .map(item => map(item.fileName, item.textSpan).start).sort((a, b) => a - b));
  assert.deepEqual(localReferences, [text.indexOf('let local') + 4, text.indexOf('return local') + 7]);
  const completions = at => withJavaScriptProject([source], source.path, at, (service, file, pos) =>
    service.getCompletionsAtPosition(file, pos, {}).entries.map(entry => entry.name));
  assert.ok(completions(text.indexOf('return local') + 7).includes('localValue'));
  assert.ok(!completions(text.lastIndexOf('value')).includes('localValue'));
});
