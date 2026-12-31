import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('json', json);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('powershell', powershell);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('python', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('css', css);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('ini', ini);
hljs.registerLanguage('plaintext', plaintext);

const LANGUAGE_ALIASES: Record<string, { id: string; label: string }> = {
  ts: { id: 'typescript', label: 'TypeScript' },
  typescript: { id: 'typescript', label: 'TypeScript' },
  tsx: { id: 'typescript', label: 'TSX' },
  jsx: { id: 'typescript', label: 'JSX' },
  js: { id: 'javascript', label: 'JavaScript' },
  javascript: { id: 'javascript', label: 'JavaScript' },
  mjs: { id: 'javascript', label: 'JavaScript' },
  cjs: { id: 'javascript', label: 'JavaScript' },
  html: { id: 'xml', label: 'HTML' },
  xml: { id: 'xml', label: 'XML' },
  svg: { id: 'xml', label: 'SVG' },
  json: { id: 'json', label: 'JSON' },
  jsonc: { id: 'json', label: 'JSON' },
  sh: { id: 'bash', label: 'Shell' },
  bash: { id: 'bash', label: 'Bash' },
  shell: { id: 'bash', label: 'Shell' },
  zsh: { id: 'bash', label: 'Zsh' },
  console: { id: 'bash', label: 'Terminal' },
  terminal: { id: 'bash', label: 'Terminal' },
  ps1: { id: 'powershell', label: 'PowerShell' },
  pwsh: { id: 'powershell', label: 'PowerShell' },
  powershell: { id: 'powershell', label: 'PowerShell' },
  sql: { id: 'sql', label: 'SQL' },
  postgres: { id: 'sql', label: 'SQL' },
  postgresql: { id: 'sql', label: 'SQL' },
  py: { id: 'python', label: 'Python' },
  python: { id: 'python', label: 'Python' },
  rs: { id: 'rust', label: 'Rust' },
  rust: { id: 'rust', label: 'Rust' },
  css: { id: 'css', label: 'CSS' },
  scss: { id: 'css', label: 'SCSS' },
  yml: { id: 'yaml', label: 'YAML' },
  yaml: { id: 'yaml', label: 'YAML' },
  md: { id: 'markdown', label: 'Markdown' },
  markdown: { id: 'markdown', label: 'Markdown' },
  diff: { id: 'diff', label: 'Diff' },
  patch: { id: 'diff', label: 'Patch' },
  toml: { id: 'ini', label: 'TOML' },
  ini: { id: 'ini', label: 'INI' },
  env: { id: 'ini', label: 'ENV' },
  txt: { id: 'plaintext', label: 'Texto' },
  text: { id: 'plaintext', label: 'Texto' },
  plaintext: { id: 'plaintext', label: 'Texto' },
  output: { id: 'plaintext', label: 'Salida' },
  log: { id: 'plaintext', label: 'Log' },
  process: { id: 'bash', label: 'Proceso' },
  tool: { id: 'plaintext', label: 'Herramienta' },
  step: { id: 'plaintext', label: 'Paso' },
};

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeLanguage(raw?: string): { id: string; label: string } {
  const token = (raw ?? '')
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase()
    .replace(/^lang(?:uage)?[-:]/, '');
  if (!token) return { id: 'plaintext', label: 'Código' };
  const mapped = LANGUAGE_ALIASES[token];
  if (mapped) return mapped;
  if (hljs.getLanguage(token)) {
    return { id: token, label: token.toUpperCase() };
  }
  return { id: 'plaintext', label: token.toUpperCase() };
}

export function highlightCodeHtml(code: string, language?: string): string {
  const { id } = normalizeLanguage(language);
  try {
    if (id !== 'plaintext' && hljs.getLanguage(id)) {
      return hljs.highlight(code, { language: id, ignoreIllegals: true }).value;
    }
    return escapeHtml(code);
  } catch {
    return escapeHtml(code);
  }
}

/**
 * Splits highlight.js HTML output into independent line strings, closing and
 * reopening active `<span>` tags across line boundaries so line-numbered tables
 * always emit balanced markup per row.
 */
export function highlightCodeLines(code: string, language?: string): string[] {
  const html = highlightCodeHtml(code, language);
  const rawLines = html.split('\n');
  const result: string[] = [];
  const openTags: string[] = [];
  const tagRegex = /<\/?span(?:\s+[^>]*)?>/g;

  for (const rawLine of rawLines) {
    const prefix = openTags.join('');
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(rawLine)) !== null) {
      const tag = match[0];
      if (tag.startsWith('</')) {
        openTags.pop();
      } else {
        openTags.push(tag);
      }
    }
    const suffix = '</span>'.repeat(openTags.length);
    result.push(`${prefix}${rawLine}${suffix}`);
  }

  return result;
}
