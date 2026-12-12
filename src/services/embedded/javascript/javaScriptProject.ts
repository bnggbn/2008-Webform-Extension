import * as ts from 'typescript';
import { projectAspxEmbeddedRegions } from '../../../projection/aspxEmbeddedProjection';
import * as path from 'path';

export type ScriptSource = { path: string; text: string; markup: boolean };

const libraryPath = ts.getDefaultLibFilePath({});
const libraryDirectory = path.dirname(libraryPath);
const libraries = new Map<string, string>();

function readLibrary(file: string): string | undefined {
  const name = path.relative(libraryDirectory, file);
  if (!/^lib(?:\.[\w.]+)?\.d\.ts$/.test(name)) {
    return undefined;
  }
  const cached = libraries.get(name);
  if (cached !== undefined) {
    return cached;
  }
  const text = ts.sys.readFile(path.join(libraryDirectory, name));
  if (text !== undefined) {
    libraries.set(name, text);
  }
  return text;
}

export function withJavaScriptProject<T>(
  sources: ScriptSource[], sourcePath: string, offset: number,
  query: (service: ts.LanguageService, file: string, position: number,
    mapSpan: (file: string, span: ts.TextSpan) => { path: string; start: number; end: number } | undefined) => T,
  includeStandardLibrary = false
): T | undefined {
  const scripts = new Map<string, { source: ScriptSource; text: string; base: number; start: number; end: number;
    serverTags: { start: number; end: number }[] }>();
  for (const source of sources) {
    if (!source.markup) {
      scripts.set(source.path.replace(/\\/g, '/'), {
        source, text: source.text, base: 0, start: 0, end: source.text.length, serverTags: [],
      });
      continue;
    }
    for (const region of projectAspxEmbeddedRegions(source.text)) {
      if (region.language !== 'javascript') {
        continue;
      }
      const prefix = region.source === 'attribute' ? '(function(event){' : '';
      const suffix = prefix ? '\n});' : region.isModule ? '\nexport {};' : '';
      const text = prefix + region.projectedText + suffix;
      scripts.set(source.path.replace(/\\/g, '/') + '.' + region.documentStart + '.js', {
        source, text, base: region.documentStart - prefix.length,
        start: region.documentStart, end: region.documentEnd, serverTags: region.serverTags,
      });
    }
  }
  const active = [...scripts].find(([, script]) =>
    script.source.path === sourcePath && offset >= script.start && offset <= script.end &&
    !script.serverTags.some(tag => offset >= script.start + tag.start && offset < script.start + tag.end));
  if (!active) {
    return undefined;
  }
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({
      allowJs: true, noLib: !includeStandardLibrary, lib: ['lib.es5.d.ts', 'lib.dom.d.ts'], target: ts.ScriptTarget.Latest,
    }),
    getScriptFileNames: () => [...scripts.keys()],
    getScriptVersion: () => '0',
    getScriptSnapshot: file => {
      const text = scripts.get(file)?.text ?? readLibrary(file);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => '/',
    getDefaultLibFileName: () => libraryPath,
    fileExists: file => scripts.has(file) || readLibrary(file) !== undefined,
    readFile: file => scripts.get(file)?.text ?? readLibrary(file),
  });
  try {
    return query(service, active[0], offset - active[1].base, (file, span) => {
      const script = scripts.get(file);
      if (!script) {
        return undefined;
      }
      const start = script.base + span.start;
      const end = start + span.length;
      if (start < script.start || end > script.end ||
          script.serverTags.some(tag => start < script.start + tag.end && end > script.start + tag.start)) {
        return undefined;
      }
      return { path: script.source.path, start, end };
    });
  } finally {
    service.dispose();
  }
}
