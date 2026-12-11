import { parseAspxEmbeddedRegions } from '../parser/embedded/embeddedRegionParser';
import { EmbeddedLanguage, EmbeddedRegion } from '../parser/embedded/types';
import { serverTagEnd } from '../parser/embedded/htmlOpenTagParser';

export type { EmbeddedLanguage } from '../parser/embedded/types';

export type EmbeddedProjectionRegion = EmbeddedRegion & {
  projectedText: string;
};

export function projectAspxEmbeddedRegions(documentText: string): EmbeddedProjectionRegion[] {
  return parseAspxEmbeddedRegions(documentText).map(region => ({
    ...region,
    projectedText: sanitizeServerTags(region.originalText, region.language),
  }));
}

export function toDocumentOffset(region: EmbeddedProjectionRegion, projectedOffset: number): number {
  return region.documentStart + projectedOffset;
}

function sanitizeServerTags(text: string, language: EmbeddedLanguage): string {
  let output = '';
  let cursor = 0;

  while (cursor < text.length) {
    const tagStart = text.indexOf('<%', cursor);
    if (tagStart < 0) {
      output += text.slice(cursor);
      break;
    }

    output += text.slice(cursor, tagStart);

    const tagEnd = serverTagEnd(text, tagStart);
    const tagText = text.slice(tagStart, tagEnd ?? text.length);
    const seed = tagEnd === undefined ? '' : getPlaceholderSeed(tagText, language);
    output += buildPaddedReplacement(tagText, seed, !seed && !tagText.startsWith('<%--'));
    cursor = tagEnd ?? text.length;
  }

  return output;
}

function getPlaceholderSeed(tagText: string, language: EmbeddedLanguage): string {
  const normalized = tagText.slice(2).trimStart();
  if (normalized.startsWith('--')) {
    return '';
  }

  if (/^[=:#$]/.test(normalized)) {
    return language === 'javascript' ? 'null' : 'inherit';
  }

  return '';
}

function buildPaddedReplacement(original: string, seed: string, preserveLineEndings: boolean): string {
  // Newlines in a server expression are not part of the client literal it appears inside.
  const chars = original.replace(preserveLineEndings ? /[^\r\n]/g : /[\s\S]/g, ' ').split('');
  if (!seed) {
    return chars.join('');
  }

  let targetIndex = 0;
  for (const char of seed) {
    while (targetIndex < chars.length && (chars[targetIndex] === '\r' || chars[targetIndex] === '\n')) {
      targetIndex++;
    }
    if (targetIndex >= chars.length) {
      break;
    }
    chars[targetIndex] = char;
    targetIndex++;
  }

  return chars.join('');
}
