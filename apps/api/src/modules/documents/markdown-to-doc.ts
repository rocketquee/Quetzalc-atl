import type {
  DocumentSection,
  DocumentTable,
  PresentationSlide,
  SpreadsheetSheet,
} from '@quetzalcoatl/contracts';

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(line.trim());
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .trim();
}

export function parseMarkdownToSections(markdown: string): DocumentSection[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: DocumentSection[] = [];
  let current: DocumentSection = {};

  const flush = () => {
    if (
      current.heading ||
      current.body ||
      (current.bullets && current.bullets.length > 0) ||
      current.table
    ) {
      sections.push(current);
      current = {};
    }
  };

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    // Fenced code block -> monospace body paragraph
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      const codeText = codeLines.join('\n').trim();
      if (codeText) {
        if (current.body || current.table || current.bullets) flush();
        current.body = codeText;
        flush();
      }
      continue;
    }

    // Heading
    const headingMatch = /^#{1,4}\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      flush();
      current.heading = stripInlineMarkdown(headingMatch[1] ?? '');
      i += 1;
      continue;
    }

    // Markdown Table
    if (
      raw.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? '')
    ) {
      const headers = parseTableRow(raw).map(stripInlineMarkdown);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').includes('|')) {
        const rowLine = lines[i] ?? '';
        if (rowLine.trim().length === 0) break;
        const parsed = parseTableRow(rowLine).map(stripInlineMarkdown);
        rows.push(headers.map((_, idx) => parsed[idx] ?? ''));
        i += 1;
      }
      const table: DocumentTable = { headers, rows };
      if (current.table) flush();
      current.table = table;
      flush();
      continue;
    }

    // Bullets or numbered list
    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const candidate = (lines[i] ?? '').trim();
        if (/^[-*]\s+/.test(candidate)) {
          items.push(stripInlineMarkdown(candidate.replace(/^[-*]\s+/, '')));
          i += 1;
        } else if (/^\d+\.\s+/.test(candidate)) {
          items.push(stripInlineMarkdown(candidate.replace(/^\d+\.\s+/, '')));
          i += 1;
        } else {
          break;
        }
      }
      current.bullets = [...(current.bullets ?? []), ...items];
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [stripInlineMarkdown(trimmed)];
    i += 1;
    while (i < lines.length) {
      const nextRaw = lines[i] ?? '';
      const nextTrimmed = nextRaw.trim();
      if (
        nextTrimmed.length === 0 ||
        nextTrimmed.startsWith('```') ||
        /^#{1,4}\s+/.test(nextTrimmed) ||
        /^[-*]\s+/.test(nextTrimmed) ||
        /^\d+\.\s+/.test(nextTrimmed) ||
        (nextRaw.includes('|') &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1] ?? ''))
      ) {
        break;
      }
      paraLines.push(stripInlineMarkdown(nextTrimmed));
      i += 1;
    }
    const paragraph = paraLines.join(' ');
    current.body = current.body ? `${current.body}\n\n${paragraph}` : paragraph;
  }

  flush();
  return sections;
}

export function sanitizeSheetName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || fallback).slice(0, 31);
}

export function parseMarkdownToSheets(
  markdown: string,
  title: string,
): SpreadsheetSheet[] {
  const sections = parseMarkdownToSections(markdown);
  const sheets: SpreadsheetSheet[] = [];
  let tableIdx = 1;

  for (const section of sections) {
    if (section.table && section.table.headers.length > 0) {
      const sheetName = sanitizeSheetName(
        section.heading || `Tabla ${tableIdx}`,
        `Tabla ${tableIdx}`,
      );
      sheets.push({
        name: sheetName,
        headers: section.table.headers,
        rows: section.table.rows.map((row) =>
          row.map((cell) => {
            const num = Number(cell.replace(/,/g, ''));
            return cell.trim().length > 0 && Number.isFinite(num) && /^-?\d+(\.\d+)?$/.test(cell.replace(/,/g, '').trim())
              ? num
              : cell;
          }),
        ),
      });
      tableIdx += 1;
    }
  }

  if (sheets.length === 0) {
    const rows: Array<Array<string | number | null>> = [];
    for (const section of sections) {
      const topic = section.heading || title;
      if (section.body) {
        rows.push([topic, 'Texto', section.body]);
      }
      for (const bullet of section.bullets ?? []) {
        rows.push([topic, 'Punto', bullet]);
      }
    }
    if (rows.length === 0) {
      rows.push([title, 'Contenido', stripInlineMarkdown(markdown) || 'Sin contenido']);
    }
    sheets.push({
      name: sanitizeSheetName(title, 'Resumen'),
      headers: ['Sección', 'Tipo', 'Contenido'],
      rows,
    });
  }

  // Ensure unique sheet names
  const used = new Set<string>();
  return sheets.map((sheet, idx) => {
    let name = sheet.name;
    if (used.has(name.toLowerCase())) {
      name = sanitizeSheetName(`${name.slice(0, 27)} ${idx + 1}`, `Hoja ${idx + 1}`);
    }
    used.add(name.toLowerCase());
    return { ...sheet, name };
  });
}

export function parseMarkdownToSlides(
  markdown: string,
  title: string,
): PresentationSlide[] {
  const sections = parseMarkdownToSections(markdown);
  const slides: PresentationSlide[] = [];

  for (const section of sections) {
    const slideTitle = section.heading || title;
    const bullets: string[] = [];
    if (section.body) {
      for (const line of section.body.split(/\n+/)) {
        const cleaned = line.trim();
        if (cleaned) bullets.push(cleaned);
      }
    }
    if (section.bullets) {
      bullets.push(...section.bullets);
    }

    if (bullets.length > 7 && !section.table) {
      for (let idx = 0; idx < bullets.length; idx += 6) {
        const chunk = bullets.slice(idx, idx + 6);
        slides.push({
          title: idx === 0 ? slideTitle : `${slideTitle} (cont.)`,
          bullets: chunk,
        });
      }
    } else {
      slides.push({
        title: slideTitle,
        bullets: bullets.length > 0 ? bullets : undefined,
        table: section.table,
      });
    }
  }

  if (slides.length === 0) {
    slides.push({
      title,
      bullets: [stripInlineMarkdown(markdown).slice(0, 400) || 'Sin contenido'],
    });
  }

  return slides;
}
