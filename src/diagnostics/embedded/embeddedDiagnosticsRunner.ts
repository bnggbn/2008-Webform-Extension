import * as vscode from 'vscode';
import { toSeverity } from '../../config/ruleConfig';
import { isEmbeddedDebugLogsEnabled, RuleLevel, WebFormsSettings } from '../../config/settings';
import { logOutput } from '../../logging/outputChannel';
import { DiagnosticKind } from '../../models/diagnosticKinds';
import { projectAspxEmbeddedRegions } from '../../projection/aspxEmbeddedProjection';
import { collectProjectedAspxServerTagDiagnostics } from '../../projection/aspxServerTagValidation';
import { collectProjectedCssDiagnostics } from '../../services/embedded/css/aspxCssValidation';
import { collectProjectedJavaScriptDiagnostics } from '../../services/embedded/javascript/aspxJavaScriptValidation';
import { tryReadFile } from '../../utils/fileUtils';
import { isMarkupFile } from '../../utils/pathUtils';
import { positionAt } from '../../utils/textUtils';
import { buildEmbeddedRegionDebugLines } from './embeddedDebugLog';

export class EmbeddedDiagnosticsRunner {
  constructor(private readonly settings: WebFormsSettings, private readonly collection: vscode.DiagnosticCollection) {}

  refreshFile(filePath: string): void {
    if (!isMarkupFile(filePath)) return;
    const uri = vscode.Uri.file(filePath);
    const text = tryReadFile(filePath);
    if (text === undefined) {
      this.collection.delete(uri);
      return;
    }
    const unclosed: number[] = [];
    const regions = projectAspxEmbeddedRegions(text, offset => unclosed.push(offset));
    const diagnostics: vscode.Diagnostic[] = [];
    const add = (level: RuleLevel, kind: DiagnosticKind, collect: () => { start: number; length: number; message: string }[]) => {
      if (level === 'off') return;
      for (const item of collect()) {
        const start = positionAt(text, item.start);
        const end = positionAt(text, item.start + item.length);
        const diagnostic = new vscode.Diagnostic(new vscode.Range(start.line, start.character, end.line, end.character),
          item.message, toSeverity(level));
        diagnostic.source = 'webformsHelper';
        diagnostic.code = kind;
        diagnostics.push(diagnostic);
      }
    };
    const rules = this.settings.rules;
    add(rules.embeddedJavaScriptParseError, DiagnosticKind.AspxEmbeddedJavaScriptParseError, () => collectProjectedJavaScriptDiagnostics(text, regions));
    add(rules.embeddedCssParseError, DiagnosticKind.AspxEmbeddedCssParseError, () => collectProjectedCssDiagnostics(text, regions));
    add(rules.unclosedAspServerTag, DiagnosticKind.AspxUnclosedServerTag, () => collectProjectedAspxServerTagDiagnostics(text, regions, unclosed));
    if (isEmbeddedDebugLogsEnabled()) {
      for (const line of buildEmbeddedRegionDebugLines(text, 'Embedded', regions)) logOutput(line);
    }
    if (diagnostics.length) this.collection.set(uri, diagnostics);
    else this.collection.delete(uri);
  }
}
