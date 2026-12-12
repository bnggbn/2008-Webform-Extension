import { getCSSLanguageService, TextDocument } from 'vscode-css-languageservice';
import { serverTagEnd } from '../../../parser/embedded/htmlOpenTagParser';
import { EmbeddedProjectionRegion, projectAspxEmbeddedRegions } from '../../../projection/aspxEmbeddedProjection';

export const cssService = getCSSLanguageService();

export function createCssDocument(region: EmbeddedProjectionRegion) {
  const prefix = region.source === 'attribute' ? 'x{' : '';
  const document = TextDocument.create('embedded:///style.css', 'css', 0,
    prefix + region.projectedText + (prefix ? '}' : ''));
  return { document, stylesheet: cssService.parseStylesheet(document), prefixLength: prefix.length };
}

export function collectProjectedCssDiagnostics(documentText: string, regions = projectAspxEmbeddedRegions(documentText)) {
  return regions
    .filter(region => region.language === 'css')
    .flatMap(region => {
      const { document, stylesheet, prefixLength } = createCssDocument(region);
      return cssService.doValidation(document, stylesheet).flatMap(diagnostic => {
        if (!String(diagnostic.code).startsWith('css-')) {
          return [];
        }
        const offset = document.offsetAt(diagnostic.range.start) - prefixLength;
        if (offset < 0 || offset > region.originalText.length ||
            isInsideServerTag(region.originalText, offset)) {
          return [];
        }
        const length = Math.max(1, document.offsetAt(diagnostic.range.end) - prefixLength - offset);
        return [{ start: region.documentStart + offset, length, message: diagnostic.message, region }];
      });
    });
}

function isInsideServerTag(text: string, offset: number): boolean {
  const start = text.lastIndexOf('<%', offset);
  if (start < 0) {
    return false;
  }
  const end = serverTagEnd(text, start);
  return end === undefined || offset < end ||
    (offset === text.length && text.slice(end).trim() === '' && text.slice(0, start).trim() === '');
}
