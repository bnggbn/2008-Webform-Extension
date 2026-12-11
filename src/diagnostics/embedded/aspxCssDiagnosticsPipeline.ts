import * as vscode from 'vscode';
import { WebFormsSettings } from '../../config/settings';
import { DiagnosticKind } from '../../models/diagnosticKinds';
import { projectAspxEmbeddedRegions } from '../../projection/aspxEmbeddedProjection';
import { WorkspaceScanner } from '../../scanner/workspaceScanner';
import { collectProjectedCssDiagnostics } from '../../services/embedded/css/aspxCssValidation';
import { EmbeddedDiagnosticsRunner } from './embeddedDiagnosticsRunner';

export class AspxCssDiagnosticsPipeline {
  private readonly runner: EmbeddedDiagnosticsRunner;

  constructor(settings: WebFormsSettings, scanner: WorkspaceScanner, collection: vscode.DiagnosticCollection) {
    this.runner = new EmbeddedDiagnosticsRunner({
      collection,
      scanner,
      logPrefix: 'Embedded CSS',
      diagnosticKind: DiagnosticKind.AspxEmbeddedCssParseError,
      getRuleSettingValue: () => settings.rules.embeddedCssParseError,
      isDiagnosticsEnabled: () => settings.enableDiagnostics,
      getProjectedRegions: text => projectAspxEmbeddedRegions(text)
        .filter(region => region.language === 'css'),
      collectDiagnostics: text => collectProjectedCssDiagnostics(text),
    });
  }

  refreshAll(): void { this.runner.refreshAll(); }
  refreshPaths(paths: string[]): void { this.runner.refreshPaths(paths); }
  deleteFile(filePath: string): void { this.runner.deleteFile(filePath); }
}
