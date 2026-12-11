import { WebFormKind } from '../models/webFormEntry';
import { detectWebFormKind } from '../resolver/namingConventionResolver';
import { parseAspxEmbeddedRegions } from './embedded/embeddedRegionParser';
import { readAttribute } from './embedded/htmlOpenTagParser';

export type DirectiveInfo = {
  kind: WebFormKind;
  inherits?: string;
  codeFile?: string;
  codeBehindDirective?: string;
  serverControlIds: string[];
};

export function parseDirectiveInfo(markup: string, filePath: string): DirectiveInfo {
  const ids = new Set<string>();
  const info: DirectiveInfo = { kind: detectWebFormKind(filePath), serverControlIds: [] };
  parseAspxEmbeddedRegions(markup, {
    directive(name, attributes) {
      if (/^(page|control|master|webhandler|webservice)$/.test(name)) {
        const value = (key: string) => attributes.find(attribute => attribute.name.toLowerCase() === key)?.value;
        info.inherits = value('inherits');
        info.codeBehindDirective = value('codebehind');
        info.codeFile = value('codefile') || info.codeBehindDirective;
      }
    },
    tag(tag) {
      if (readAttribute(tag.raw, 'runat')?.toLowerCase() === 'server') {
        const id = readAttribute(tag.raw, 'id');
        if (id && !id.includes('<%')) {
          ids.add(id);
        }
      }
    },
  });
  info.serverControlIds = [...ids];
  return info;
}
