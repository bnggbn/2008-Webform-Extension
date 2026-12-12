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
  const count = Number(process.env.WEBFORMS_BENCH_PAGES ?? 0);
  if (count) require('./workspaceBenchmark').generate(workspace, count);
  const fixtures = {
    'Default.aspx': [
      '<%@ Page MasterPageFile="Layout.master" CodeFile="Default.aspx.cs" Inherits="SitePage" %>',
      '<%@ Register TagPrefix="ui" TagName="Widget" Src="Widget.ascx" %>',
      '<%@ Register TagPrefix="ui" TagName="Unused" Src="Unused.ascx" %>',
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
    'tracked.js': 'trackedHandler();',
    'Elsewhere.master': '<%@ Master %><script>function masterFunction() {}</script>',
    'Unused.ascx': '<%@ Control %><script>function controlFunction() {}</script>',
    'Members.aspx': '<%@ Page CodeFile="Members.aspx.cs" Inherits="Members" %>\n<%= this.Inherited %>\n<%= this.OtherPart %>\n<%= this.Choose() %>\n<%= this.NeedsArgument() %>',
    'Members.aspx.cs': 'partial class Members : Parent {\n  string Choose() { return OtherPart; }\n  string Choose(int i) { return Inherited; }\n  int NeedsArgument(int value) { return value; }\n}',
    'MembersPart.cs': 'partial class Members { protected string OtherPart; }',
    'Parent.cs': 'class Parent { protected string Inherited; }',
  };
  for (const [file, text] of Object.entries(fixtures)) {
    fs.writeFileSync(path.join(workspace, file), text);
  }
  const csharpExtensions = process.env.WEBFORMS_CSHARP_EXTENSION_PATHS?.split(path.delimiter).filter(Boolean) ?? [];
  if (csharpExtensions.length && !process.env.WEBFORMS_LOOSE_WEBSITE) {
    const projectId = '{3D2D739A-4661-4A54-80D1-9DFACC3B47B1}';
    const project = process.env.WEBFORMS_LEGACY_APPLICATION ? [
      '<Project ToolsVersion="3.5" DefaultTargets="Build" xmlns="http://schemas.microsoft.com/developer/msbuild/2003">',
      '<PropertyGroup><ProjectGuid>' + projectId + '</ProjectGuid><OutputType>Library</OutputType>',
      '<AssemblyName>Fixture</AssemblyName><TargetFrameworkVersion>v3.5</TargetFrameworkVersion><OutputPath>bin/</OutputPath></PropertyGroup>',
      '<ItemGroup><Reference Include="System" /><Reference Include="System.Web" />',
      ...Object.keys(fixtures).filter(name => name.endsWith('.cs')).map(name => '<Compile Include="' + name + '" />'),
      '</ItemGroup><Import Project="$(MSBuildToolsPath)/Microsoft.CSharp.targets" /></Project>',
    ].join('\n') : '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>';
    fs.writeFileSync(path.join(workspace, 'Fixture.csproj'), project);
    fs.writeFileSync(path.join(workspace, 'Fixture.sln'), [
      'Microsoft Visual Studio Solution File, Format Version 10.00',
      '# Visual Studio 2008',
      'Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "Fixture", "Fixture.csproj", "' + projectId + '"',
      'EndProject', 'Global', 'GlobalSection(SolutionConfigurationPlatforms) = preSolution',
      'Debug|Any CPU = Debug|Any CPU', 'EndGlobalSection', 'GlobalSection(ProjectConfigurationPlatforms) = postSolution',
      projectId + '.Debug|Any CPU.ActiveCfg = Debug|Any CPU', projectId + '.Debug|Any CPU.Build.0 = Debug|Any CPU',
      'EndGlobalSection', 'EndGlobal',
    ].join('\r\n'));
  }
  try {
    delete process.env.ELECTRON_RUN_AS_NODE;
    const vscodeExecutablePath = process.env.WEBFORMS_VSCODE_EXECUTABLE ??
      await downloadAndUnzipVSCode(process.env.WEBFORMS_VSCODE_VERSION ?? 'stable');
    const userData = path.join(directory, 'user');
    fs.mkdirSync(path.join(userData, 'User'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'User', 'settings.json'), JSON.stringify({
      'extensions.autoUpdate': false,
      'extensions.autoCheckUpdates': false,
      'dotnet.defaultSolution': csharpExtensions.length && !process.env.WEBFORMS_LOOSE_WEBSITE ? 'Fixture.sln' : undefined,
    }));
    const extensions = path.join(directory, 'extensions');
    fs.mkdirSync(extensions, { recursive: true });
    for (const extension of csharpExtensions) {
      fs.cpSync(path.resolve(extension), path.join(extensions, path.basename(extension)), { recursive: true });
    }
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
      extensionDevelopmentPath,
      extensionTestsPath: require.resolve(count ? './workspaceBenchmark' : './suite'),
      extensionTestsEnv: { WEBFORMS_TEST_REAL_CSHARP: csharpExtensions.length > 0 ? '1' : '0' },
      launchArgs: [workspace, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
        '--user-data-dir', userData, '--extensions-dir', extensions],
    });
    if (count) {
      const logs = path.join(userData, 'logs');
      const file = fs.readdirSync(logs, { recursive: true })
        .find(name => name.endsWith('WebForms Helper.log'));
      assert.ok(file, 'WebForms output log for the initial scan');
      const output = fs.readFileSync(path.join(logs, file), 'utf8');
      const activated = /\[([^\]]+)\] Activating extension\./.exec(output);
      const scanned = /\[([^\]]+)\] Initial workspace scan completed\./.exec(output);
      assert.ok(activated && scanned, 'initial activation and scan completion markers');
      console.log('Initial index ready after activation entry (ms): ' + (Date.parse(scanned[1]) - Date.parse(activated[1])));
    }
  } finally {
    // A Roslyn BuildHost can outlive Code on Windows and retain the workspace as its current directory.
    if (process.platform === 'win32' && csharpExtensions.length) {
      const stopBuildHosts = [
        "$prefix = [IO.Path]::GetFullPath($env:WEBFORMS_TEST_EXTENSIONS) + '\\'",
        "Get-CimInstance Win32_Process -Filter \"Name = 'dotnet.exe'\" | Where-Object {",
        "  $_.CommandLine -and $_.CommandLine.IndexOf($prefix, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and",
        "  $_.CommandLine.Contains('Microsoft.CodeAnalysis.Workspaces.MSBuild.BuildHost.dll')",
        "} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }",
      ].join('\n');
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', stopBuildHosts], {
        windowsHide: true, env: { ...process.env, WEBFORMS_TEST_EXTENSIONS: path.join(directory, 'extensions') },
      });
    }
    await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
