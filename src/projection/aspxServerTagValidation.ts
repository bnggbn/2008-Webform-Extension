import { parseAspxEmbeddedRegions } from '../parser/embedded/embeddedRegionParser';
import { serverTagEnd } from '../parser/embedded/htmlOpenTagParser';
import { EmbeddedRegion } from '../parser/embedded/types';

type ServerTagDiagnostic = {
  start: number;
  length: number;
  message: string;
};

export function collectProjectedAspxServerTagDiagnostics(documentText: string, parsedRegions?: EmbeddedRegion[], unclosed: number[] = []): ServerTagDiagnostic[] {
  const diagnostics: ServerTagDiagnostic[] = [];
  function report(start: number): void {
    const comment = documentText.startsWith('<%--', start);
    diagnostics.push({
      start,
      length: comment ? 4 : 2,
      message: comment ? "'--%>' expected to close ASP comment." : "'%>' expected to close ASP server tag.",
    });
  }
  const regions = parsedRegions ?? parseAspxEmbeddedRegions(documentText, { unclosedServerTag: report });
  unclosed.forEach(report);
  for (const region of regions) {
    const text = region.originalText;
    let index = 0;
    while ((index = text.indexOf('<%', index)) >= 0) {
      const end = serverTagEnd(text, index);
      if (end === undefined) {
        report(region.documentStart + index);
        break;
      }
      index = end;
    }
  }
  return diagnostics.sort((left, right) => left.start - right.start);
}
