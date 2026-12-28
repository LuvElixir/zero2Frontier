// 极简 Markdown 渲染：标题、段落、列表、表格、引用、分割线，以及 **粗体**、`代码`、[链接](https://…)。
// 只用于渲染本仓库里的课程文档，不追求完备；所有文本先转义再处理行内标记。

import { esc, html, raw, toHtml } from './dom.js';

const inline = (text) => {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$1" target="_blank" rel="noopener">$2</a>');
  return raw(s);
};

const isTableSep = (line) => /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line) || /^\s*\|?\s*:?-{3,}:?\s*\|?\s*$/.test(line);

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const startsBlock = (line, next) =>
  /^#{1,6}\s+/.test(line) ||
  /^---+$/.test(line.trim()) ||
  /^>\s?/.test(line) ||
  /^\s*[-*]\s+/.test(line) ||
  /^\s*\d+\.\s+/.test(line) ||
  (line.includes('|') && next !== undefined && isTableSep(next));

export function renderMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(html`<h${level}>${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      out.push(raw('<hr>'));
      i += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(html`<blockquote><p>${inline(buf.join(' '))}</p></blockquote>`);
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cellsOf(line);
      i += 2;
      const body = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        body.push(cellsOf(lines[i]));
        i += 1;
      }
      out.push(html`
        <table>
          <thead>
            <tr>
              ${head.map((c) => html`<th>${inline(c)}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${body.map(
              (row) => html`<tr>
                ${head.map((_, ci) => html`<td>${inline(row[ci] ?? '')}</td>`)}
              </tr>`,
            )}
          </tbody>
        </table>
      `);
      continue;
    }

    const ul = /^\s*[-*]\s+/.test(line);
    const ol = /^\s*\d+\.\s+/.test(line);
    if (ul || ol) {
      const items = [];
      while (i < lines.length) {
        const m = ul ? /^\s*[-*]\s+(.*)$/.exec(lines[i]) : /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push(m[1]);
        i += 1;
      }
      const tag = ul ? 'ul' : 'ol';
      out.push(html`<${tag}>${items.map((item) => html`<li>${inline(item)}</li>`)}</${tag}>`);
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines[i], lines[i + 1])) {
      para.push(lines[i]);
      i += 1;
    }
    if (para.length > 0) out.push(html`<p>${inline(para.join(' '))}</p>`);
    else i += 1;
  }

  return raw(out.map(toHtml).join('\n'));
}
