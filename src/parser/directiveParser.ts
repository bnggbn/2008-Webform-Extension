import { WebFormKind } from '../models/webFormEntry';
import { detectWebFormKind } from '../resolver/namingConventionResolver';
import { parseAspxEmbeddedRegions } from './embedded/embeddedRegionParser';
import { shouldProjectTag } from './embedded/embeddedLanguageResolver';
import { readAttribute } from './embedded/htmlOpenTagParser';

export type DirectiveInfo = {
  kind: WebFormKind;
  inherits?: string;
  codeFile?: string;
  codeBehindDirective?: string;
  scripts: string[];
  master?: string;
  controls: string[];
};

export function parseDirectiveInfo(markup: string, filePath: string): DirectiveInfo {
  const registered = new Map<string, string>();
  const used = new Set<string>();
  const info: DirectiveInfo = { kind: detectWebFormKind(filePath), scripts: [], controls: [] };
  parseAspxEmbeddedRegions(markup, {
    directive(name, attributes) {
      const value = (key: string) => attributes.find(attribute => attribute.name.toLowerCase() === key)?.value;
      if (name === 'register') {
        const src = value('src');
        if (src) registered.set((value('tagprefix') + ':' + value('tagname')).toLowerCase(), src);
      }
      if (/^(page|control|master|webhandler|webservice)$/.test(name)) {
        info.master = value('masterpagefile');
        info.inherits = value('inherits');
        info.codeBehindDirective = value('codebehind');
        info.codeFile = value('codefile') || info.codeBehindDirective;
      }
    },
    tag(tag) {
      const name = tag.name.toLowerCase();
      if (name.includes(':')) used.add(name);
      if (name === 'script' && shouldProjectTag('script', tag.raw) &&
          readAttribute(tag.raw, 'type')?.toLowerCase() !== 'module') {
        const src = readAttribute(tag.raw, 'src');
        if (src) info.scripts.push(src);
      }
    },
  });
  info.controls = [...used].flatMap(name => registered.get(name) ?? []);
  return info;
}
