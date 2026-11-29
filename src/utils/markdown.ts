import DOMPurify, { type Config } from 'dompurify';
import { Marked } from 'marked';

const defaultParser = new Marked({ breaks: true, gfm: true });

/** Markdown to HTML for `v-html`: marked passes raw HTML through untouched, so DOMPurify is the policy. */
export const renderMarkdown = (
  md: string,
  parser = defaultParser,
  policy: Config = {},
): string => DOMPurify.sanitize(parser.parse(md, { async: false }), policy);
