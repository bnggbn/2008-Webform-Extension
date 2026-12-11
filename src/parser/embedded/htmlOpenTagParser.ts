export type ParsedOpenTag = {
  start: number;
  end: number;
  raw: string;
  name: string;
};

export type ParsedAttribute = {
  name: string;
  value: string;
  valueStart: number;
};

export function serverTagEnd(text: string, start: number): number | undefined {
  const comment = text.startsWith('<%--', start);
  const delimiter = comment ? '--%>' : '%>';
  const end = text.indexOf(delimiter, start + (comment ? 4 : 2));
  return end < 0 ? undefined : end + delimiter.length;
}

export function readAttribute(tagText: string, attributeName: string): string | undefined {
  return readAttributes(tagText).find(attribute => attribute.name.toLowerCase() === attributeName)?.value;
}

export function readOpenTag(text: string, start: number): ParsedOpenTag | undefined {
  const pattern = /<([a-z][\w:.-]*)/iy;
  pattern.lastIndex = start;
  const name = pattern.exec(text)?.[1];
  if (!name) {
    return undefined;
  }
  let quote = '';
  for (let index = start + name.length + 1; index < text.length; index++) {
    if (text.startsWith('<%', index)) {
      const end = serverTagEnd(text, index);
      if (end === undefined) {
        return undefined;
      }
      index = end - 1;
      continue;
    }
    const char = text[index];
    if (quote) {
      if (char === quote) {
        quote = '';
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      const end = index + 1;
      return { start, end, raw: text.slice(start, end), name };
    } else if (char === '<') {
      return undefined;
    }
  }
  return undefined;
}

export function readAttributes(tagText: string): ParsedAttribute[] {
  const attributes: ParsedAttribute[] = [];
  const name = /^<[\w:.-]+/.exec(tagText);
  let index = name?.[0].length ?? 0;
  const attributeName = /[^\s=<>/]+/y;
  while (index < tagText.length) {
    if (tagText.startsWith('<%', index)) {
      index = serverTagEnd(tagText, index) ?? tagText.length;
      continue;
    }
    attributeName.lastIndex = index;
    const attribute = attributeName.exec(tagText);
    if (!attribute) {
      index++;
      continue;
    }
    index = attributeName.lastIndex;
    while (/\s/.test(tagText[index] ?? '')) {
      index++;
    }
    if (tagText[index] !== '=') {
      continue;
    }
    index++;
    while (/\s/.test(tagText[index] ?? '')) {
      index++;
    }
    const quote = tagText[index] === '"' || tagText[index] === "'" ? tagText[index++] : '';
    const valueStart = index;
    while (index < tagText.length) {
      if (tagText.startsWith('<%', index)) {
        index = serverTagEnd(tagText, index) ?? tagText.length;
        continue;
      }
      const char = tagText[index];
      if (quote ? char === quote : /\s|>/.test(char)) {
        break;
      }
      index++;
    }
    attributes.push({ name: attribute[0], value: tagText.slice(valueStart, index), valueStart });
    if (quote) {
      index++;
    }
  }
  return attributes;
}
