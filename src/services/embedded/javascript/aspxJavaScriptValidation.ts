import * as ts from 'typescript';
import { EmbeddedProjectionRegion, projectAspxEmbeddedRegions, toDocumentOffset } from '../../../projection/aspxEmbeddedProjection';
import { serverTagEnd } from '../../../parser/embedded/htmlOpenTagParser';

export type ProjectedJavaScriptDiagnostic = {
  start: number;
  length: number;
  message: string;
  region: EmbeddedProjectionRegion;
};

export function collectProjectedJavaScriptDiagnostics(documentText: string): ProjectedJavaScriptDiagnostic[] {
  const regions = projectAspxEmbeddedRegions(documentText)
    .filter(region => region.language === 'javascript');

  return regions.flatMap(region => collectRegionDiagnostics(region));
}

function collectRegionDiagnostics(region: EmbeddedProjectionRegion): ProjectedJavaScriptDiagnostic[] {
  const fileName = region.attributeName ? `${region.containerTag}.${region.attributeName}.js` : `${region.containerTag}.js`;
  const prefix = region.source === 'attribute' ? '(function(event){' : '';
  const result = ts.transpileModule(
    prefix + region.projectedText + (prefix ? '\n});' : ''),
    {
      fileName,
      reportDiagnostics: true,
      compilerOptions: {
        allowJs: true,
        noEmit: true,
        target: ts.ScriptTarget.Latest,
      },
    }
  );

  return (result.diagnostics ?? []).flatMap(diagnostic => {
    const projectedStart = (diagnostic.start ?? 0) - prefix.length;
    if (projectedStart < 0 || projectedStart > region.projectedText.length) {
      return [];
    }
    const serverStart = region.originalText.lastIndexOf('<%', projectedStart);
    if (serverStart >= 0 && projectedStart < (serverTagEnd(region.originalText, serverStart) ?? Infinity)) {
      return [];
    }
    const start = toDocumentOffset(region, projectedStart);
    const length = Math.max(diagnostic.length ?? 1, 1);
    return [{
      start,
      length,
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
      region,
    }];
  });
}
