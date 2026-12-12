import * as ts from 'typescript';
import { EmbeddedProjectionRegion, projectAspxEmbeddedRegions, toDocumentOffset } from '../../../projection/aspxEmbeddedProjection';

export type ProjectedJavaScriptDiagnostic = {
  start: number;
  length: number;
  message: string;
  region: EmbeddedProjectionRegion;
};

export function collectProjectedJavaScriptDiagnostics(documentText: string, regions = projectAspxEmbeddedRegions(documentText)): ProjectedJavaScriptDiagnostic[] {
  return regions.filter(region => region.language === 'javascript' && region.projectedText.trim())
    .flatMap(collectRegionDiagnostics);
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
    if (region.serverTags.some(tag => tag.start <= projectedStart && projectedStart < tag.end)) {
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
