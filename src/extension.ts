import * as vscode from 'vscode';
import { loadSettings } from './config/settings';
import { DiagnosticEngine } from './diagnostics/diagnosticEngine';
import { getOutputChannel, logOutput } from './logging/outputChannel';
import { EmbeddedJavaScriptDefinitionProvider } from './navigation/embeddedJavaScriptDefinitionProvider';
import { EmbeddedJavaScriptDocumentSymbolProvider } from './navigation/embeddedJavaScriptDocumentSymbolProvider';
import { EmbeddedWebProvider } from './navigation/embeddedWebProvider';
import { WebFormsResourceDefinitionProvider } from './navigation/webFormsResourceDefinitionProvider';
import { WebFormsCSharpDefinitionProvider } from './navigation/webFormsCSharpDefinitionProvider';
import { registerCommands } from './navigation/commands';
import { WebFormsCodeLensProvider } from './navigation/codeLensProvider';
import { RelatedFilesTreeProvider } from './navigation/relatedFilesTree';
import { FileWatcher } from './scanner/fileWatcher';
import { WorkspaceScanner } from './scanner/workspaceScanner';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(getOutputChannel());
  logOutput('Activating extension.');
  const settings = loadSettings();
  const scanner = new WorkspaceScanner(settings);
  const treeProvider = new RelatedFilesTreeProvider(scanner);
  const diagnostics = new DiagnosticEngine(settings, scanner);
  const watcher = new FileWatcher(scanner, diagnostics, treeProvider);
  const javascript = new EmbeddedJavaScriptDefinitionProvider(scanner);
  const web = new EmbeddedWebProvider();
  const resources = new WebFormsResourceDefinitionProvider();
  const markup: vscode.DocumentSelector = { language: 'webforms-aspx', scheme: 'file' };

  registerCommands(context, scanner, treeProvider);

  if (settings.enableCodeLens) {
    context.subscriptions.push(vscode.languages.registerCodeLensProvider(
      [markup, { pattern: '**/*.{ashx,asmx}' }, { pattern: '**/*.cs' }],
      new WebFormsCodeLensProvider(scanner)
    ));
  }

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('webformsHelper.relatedFiles', treeProvider)
  );

  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(
      [
        { pattern: '**/*.{aspx,ascx,master,ashx,asmx}' },
      ],
      new EmbeddedJavaScriptDocumentSymbolProvider()
    )
  );

  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider(
      [
        { language: 'webforms-aspx', scheme: 'file' },
        { language: 'javascript', scheme: 'file' },
      ],
      javascript
    )
  );
  context.subscriptions.push(vscode.languages.registerDefinitionProvider(
    markup, resources
  ));
  context.subscriptions.push(vscode.languages.registerDefinitionProvider(
    [markup, { language: 'csharp', scheme: 'file' }], new WebFormsCSharpDefinitionProvider(scanner)
  ));

  context.subscriptions.push(
    vscode.languages.registerHoverProvider(markup, javascript),
    vscode.languages.registerCompletionItemProvider(markup, javascript, '.'),
    vscode.languages.registerHoverProvider(markup, web),
    vscode.languages.registerCompletionItemProvider(markup, web, '<', ' ', ':', '.'),
    vscode.languages.registerDefinitionProvider(markup, web),
    vscode.languages.registerReferenceProvider(markup, web),
    vscode.languages.registerReferenceProvider(markup, resources)
  );

  context.subscriptions.push(
    vscode.languages.registerReferenceProvider(
      [
        { language: 'webforms-aspx', scheme: 'file' },
        { language: 'javascript', scheme: 'file' },
      ],
      javascript
    )
  );

  context.subscriptions.push(watcher);
  context.subscriptions.push(treeProvider);
  context.subscriptions.push(diagnostics);

  void scanner.refresh().then(() => {
    logOutput('Initial workspace scan completed. Running diagnostics refresh.');
    diagnostics.refreshAll();
  });
}
