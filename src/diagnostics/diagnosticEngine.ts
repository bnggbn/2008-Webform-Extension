import * as vscode from 'vscode';
import { WebFormsSettings } from '../config/settings';
import { WorkspaceScanner } from '../scanner/workspaceScanner';
import { CompatibilityDiagnosticsPipeline } from './compatibility/compatibilityDiagnosticsPipeline';
import { EmbeddedDiagnosticsRunner } from './embedded/embeddedDiagnosticsRunner';
import { StructuralDiagnosticsPipeline } from './structural/structuralDiagnosticsPipeline';

export class DiagnosticEngine implements vscode.Disposable {
  private readonly structural = vscode.languages.createDiagnosticCollection('webformsHelper-webforms');
  private readonly compatibility = vscode.languages.createDiagnosticCollection('webformsHelper-compatibility');
  private readonly embedded = vscode.languages.createDiagnosticCollection('webformsHelper-embedded');
  private readonly structuralPipeline: StructuralDiagnosticsPipeline;
  private readonly compatibilityPipeline: CompatibilityDiagnosticsPipeline;
  private readonly embeddedPipeline: EmbeddedDiagnosticsRunner;

  constructor(private readonly settings: WebFormsSettings, private readonly scanner: WorkspaceScanner) {
    this.structuralPipeline = new StructuralDiagnosticsPipeline(settings, scanner, this.structural);
    this.compatibilityPipeline = new CompatibilityDiagnosticsPipeline(settings, scanner, this.compatibility);
    this.embeddedPipeline = new EmbeddedDiagnosticsRunner(settings, this.embedded);
  }

  dispose(): void {
    this.structural.dispose();
    this.compatibility.dispose();
    this.embedded.dispose();
  }

  refreshAll(): void {
    this.structural.clear();
    this.compatibility.clear();
    this.embedded.clear();
    if (!this.settings.enableDiagnostics) return;
    this.structuralPipeline.refreshAll();
    this.compatibilityPipeline.refreshAll();
    for (const entry of this.scanner.getAllEntries()) this.embeddedPipeline.refreshFile(entry.markupPath);
  }

  refreshFile(filePath: string): void {
    if (!this.settings.enableDiagnostics) return;
    this.structuralPipeline.refreshPaths(this.scanner.getImpactedPaths(filePath));
    this.compatibilityPipeline.refreshFile(filePath);
    this.embeddedPipeline.refreshFile(filePath);
  }

  removeFile(filePath: string, stalePaths: string[]): void {
    const uri = vscode.Uri.file(filePath);
    this.structural.delete(uri);
    this.compatibility.delete(uri);
    this.embedded.delete(uri);
    if (this.settings.enableDiagnostics) this.structuralPipeline.refreshPaths(stalePaths);
  }
}
