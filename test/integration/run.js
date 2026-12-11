const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath, runTests } = require('@vscode/test-electron');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'webforms-editor-'));
  const workspace = path.join(directory, 'workspace');
  fs.mkdirSync(workspace);
  const fixtures = {
    'Default.aspx': [
      '<%@ Page MasterPageFile="Layout.master" CodeFile="Default.aspx.cs" Inherits="SitePage" %>',
      '<%@ Register TagPrefix="ui" TagName="Widget" Src="Widget.ascx" %>',
      '<ui:Widget runat="server" />',
      '<script data-key="<%= Render("x") %>">',
      'function same() { return 1; }',
      'function pageFunction() { return <%= Render("😀") %>; }',
      'function nested() { function same() { return 2; } same(); // inner',
      '}',
      '</script>',
      '<script src="site.js"></script>',
      '<script>same(); // outside',
      'external(); masterFunction(); controlFunction();</script>',
      '<button onclick="pageFunction();">Click</button>',
      '<asp:Button runat="server" ID="Save" OnClick="Save_Click" />',
      '<%= this.TitleText %>',
      '<%= this.HeaderText() %>',
      '<style>:root { --brand: red; } .sample { color: var(--brand); }</style>',
      '<link rel="stylesheet" href="site.css" />',
      '<script>document.querySelector(".sample");</script>',
      '<a href="#intro">Jump</a><section id="intro">Introduction</section>',
    ].join('\r\n'),
    'site.js': 'function external() {}\npageFunction();',
    'site.css': '.sample { color: red; }',
    'Layout.master': '<%@ Master %>\n<script>function masterFunction() {}</script>',
    'Widget.ascx': '<%@ Control %>\n<script>function controlFunction() {}</script>',
    'Default.aspx.cs': 'partial class SitePage {\n  void Save_Click() { this.Save.ToString(); }\n  string TitleText;\n  string HeaderText() { return ""; }\n}',
    'Application.aspx': '<%@ Page CodeBehind="Application.aspx.cs" Inherits="AppPage" %>\n<asp:Button runat="server" ID="Apply" />',
    'Application.aspx.cs': 'partial class AppPage {\n  void Init() { this.Apply.ToString(); }\n}',
    'Application.aspx.designer.cs': 'partial class AppPage {\n  protected object Apply;\n}',
    'Shared.js': 'ambiguous();',
    'First.aspx': '<script src="Shared.js"></script><script>function ambiguous() {}</script>',
    'Second.aspx': '<script src="Shared.js"></script><script>function ambiguous() {}</script>',
  };
  for (const [file, text] of Object.entries(fixtures)) {
    fs.writeFileSync(path.join(workspace, file), text);
  }
  const csharpExtensions = process.env.WEBFORMS_CSHARP_EXTENSION_PATHS?.split(path.delimiter).filter(Boolean) ?? [];
  if (csharpExtensions.length) {
    fs.writeFileSync(path.join(workspace, 'Fixture.csproj'),
      '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>');
  }
  try {
    delete process.env.ELECTRON_RUN_AS_NODE;
    const vscodeExecutablePath = process.env.WEBFORMS_VSCODE_EXECUTABLE ??
      await downloadAndUnzipVSCode(process.env.WEBFORMS_VSCODE_VERSION ?? 'stable');
    const userData = path.join(directory, 'user');
    const extensions = path.join(directory, 'extensions');
    const vsix = process.env.WEBFORMS_VSIX;
    let extensionDevelopmentPath = path.resolve(__dirname, '../..');
    if (vsix) {
      const [cli, ...prefix] = resolveCliArgsFromVSCodeExecutablePath(vscodeExecutablePath, { reuseMachineInstall: true });
      const cliArgs = [...prefix, '--user-data-dir', userData, '--extensions-dir', extensions];
      const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
      const codeDirectory = path.dirname(vscodeExecutablePath);
      const windowsCli = process.platform === 'win32' && [
        codeDirectory, ...fs.readdirSync(codeDirectory, { withFileTypes: true })
          .filter(entry => entry.isDirectory()).map(entry => path.join(codeDirectory, entry.name)),
      ].map(directory => path.join(directory, 'resources', 'app', 'out', 'cli.js')).find(file => fs.existsSync(file));
      if (process.platform === 'win32') assert.ok(windowsCli, 'VS Code cli.js');
      const call = args => execFileSync(windowsCli ? vscodeExecutablePath : cli,
        [...(windowsCli ? [windowsCli] : []), ...cliArgs, ...args], { env, encoding: 'utf8' });
      console.log(call(['--install-extension', path.resolve(vsix), '--force']).trim());
      assert.match(call(['--list-extensions']), /(?:^|\r?\n)bnggbn\.vscodefor08(?:\r?\n|$)/i);
      extensionDevelopmentPath = path.join(directory, 'test-harness');
      fs.mkdirSync(extensionDevelopmentPath);
      fs.writeFileSync(path.join(extensionDevelopmentPath, 'package.json'), JSON.stringify({
        name: 'webforms-test-harness', publisher: 'local', version: '1.0.0', engines: { vscode: '^1.90.0' },
      }));
    }
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath: [extensionDevelopmentPath, ...csharpExtensions],
      extensionTestsPath: require.resolve('./suite'),
      extensionTestsEnv: { WEBFORMS_TEST_REAL_CSHARP: csharpExtensions.length > 0 ? '1' : '0' },
      launchArgs: [workspace, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
        '--user-data-dir', userData, '--extensions-dir', extensions],
    });
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
