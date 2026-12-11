import { getAttributeLanguage, shouldProjectTag } from './embeddedLanguageResolver';
import { ParsedAttribute, ParsedOpenTag, readAttribute, readAttributes, readOpenTag, serverTagEnd } from './htmlOpenTagParser';
import { EmbeddedRegion } from './types';

type MarkupVisitor = {
  tag?: (tag: ParsedOpenTag) => void;
  directive?: (name: string, attributes: ParsedAttribute[]) => void;
  unclosedServerTag?: (start: number) => void;
};

export function parseAspxEmbeddedRegions(documentText: string, visitor?: MarkupVisitor): EmbeddedRegion[] {
  const regions: EmbeddedRegion[] = [];
  const closingTag = /<\/([a-z]+)\s*>/gi;
  let cursor = 0;
  while ((cursor = documentText.indexOf('<', cursor)) >= 0) {
    if (documentText.startsWith('<%', cursor)) {
      const end = serverTagEnd(documentText, cursor);
      if (end === undefined) {
        visitor?.unclosedServerTag?.(cursor);
      }
      if (visitor?.directive && end !== undefined && documentText.startsWith('<%@', cursor)) {
        const directive = /^(\s*)([a-z][\w-]*)/i.exec(documentText.slice(cursor + 3, end - 2));
        if (directive) {
          const tagStart = cursor + 3 + directive[1].length - 1;
          const tag = '<' + documentText.slice(tagStart + 1, end - 2) + '>';
          visitor.directive(directive[2].toLowerCase(), readAttributes(tag)
            .map(attribute => ({ ...attribute, valueStart: tagStart + attribute.valueStart })));
        }
      }
      cursor = end ?? documentText.length;
      continue;
    }
    if (documentText.startsWith('<!--', cursor)) {
      const end = documentText.indexOf('-->', cursor + 4);
      cursor = end < 0 ? documentText.length : end + 3;
      continue;
    }
    const tag = readOpenTag(documentText, cursor);
    if (!tag) {
      cursor++;
      continue;
    }
    cursor = tag.end;
    visitor?.tag?.(tag);
    const name = tag.name.toLowerCase();
    for (const attribute of readAttributes(tag.raw)) {
      const language = getAttributeLanguage(attribute.name.toLowerCase());
      if (!language || name.includes(':')) {
        continue;
      }
      const documentStart = tag.start + attribute.valueStart;
      regions.push({
        language,
        documentStart,
        documentEnd: documentStart + attribute.value.length,
        originalText: attribute.value,
        hasServerTags: attribute.value.includes('<%'),
        source: 'attribute',
        containerTag: tag.name,
        attributeName: attribute.name,
      });
    }
    if ((name !== 'script' && name !== 'style') || tag.raw.endsWith('/>')) {
      continue;
    }
    closingTag.lastIndex = cursor;
    let close = closingTag.exec(documentText);
    let serverStart = documentText.indexOf('<%', cursor);
    while (close) {
      if (serverStart >= 0 && serverStart < close.index) {
        const end = serverTagEnd(documentText, serverStart);
        if (end !== undefined) {
          serverStart = documentText.indexOf('<%', end);
          if (end > close.index) {
            closingTag.lastIndex = end;
            close = closingTag.exec(documentText);
          }
          continue;
        }
      }
      if (close[1].toLowerCase() === name) {
        break;
      }
      close = closingTag.exec(documentText);
    }
    const documentEnd = close?.index ?? documentText.length;
    if (shouldProjectTag(name, tag.raw)) {
      const originalText = documentText.slice(cursor, documentEnd);
      regions.push({
        language: name === 'script' ? 'javascript' : 'css',
        documentStart: cursor,
        documentEnd,
        originalText,
        hasServerTags: originalText.includes('<%'),
        source: 'tag-body',
        containerTag: name,
        isModule: name === 'script' && readAttribute(tag.raw, 'type')?.toLowerCase() === 'module',
      });
    }
    cursor = close ? closingTag.lastIndex : documentText.length;
  }
  return regions;
}
