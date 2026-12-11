import { EmbeddedProjectionRegion, projectAspxEmbeddedRegions } from '../../../projection/aspxEmbeddedProjection';

export function getJavaScriptTagBodyRegions(documentText: string): EmbeddedProjectionRegion[] {
  return projectAspxEmbeddedRegions(documentText)
    .filter(region => region.language === 'javascript' && region.source === 'tag-body');
}
