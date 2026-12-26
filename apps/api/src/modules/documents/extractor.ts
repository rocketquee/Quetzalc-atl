import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import type {
  ExtractedSheet,
  ExtractedSlide,
  ExtractDocumentRequest,
  ExtractDocumentResponse,
  OfficeExtractFormat,
} from '@quetzalcoatl/contracts';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 40_000;

export class DocumentExtractError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DocumentExtractError';
    this.statusCode = statusCode;
  }
}

export function detectDocumentFormat(
  fileName: string,
  mimeType?: string,
): OfficeExtractFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.pdf')) return 'pdf';

  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('wordprocessingml')) return 'docx';
  if (mime.includes('spreadsheetml')) return 'xlsx';
  if (mime === 'text/csv' || mime === 'application/csv') return 'csv';
  if (mime.includes('presentationml')) return 'pptx';
  if (mime === 'application/pdf') return 'pdf';
  return null;
}

function decodeBase64Safely(raw: string): Buffer {
  const cleaned = raw.includes(',') ? (raw.split(',')[1] ?? '') : raw;
  const compact = cleaned.replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/=]+$/.test(compact)) {
    throw new DocumentExtractError('El archivo no contiene base64 válido.', 400);
  }
  const buffer = Buffer.from(compact, 'base64');
  if (buffer.length === 0) {
    throw new DocumentExtractError('El archivo adjunto está vacío.', 400);
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new DocumentExtractError(
      'El archivo supera el límite máximo permitido de 10 MB.',
      413,
    );
  }
  return buffer;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCharCode(Number.parseInt(code, 10)),
    )
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const src = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i] ?? '';
    const next = src[i + 1] ?? '';

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

function excelCellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('').trim();
    }
    if ('result' in value && value.result !== undefined && value.result !== null) {
      return String(value.result).trim();
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
    if ('formula' in value && typeof value.formula === 'string') {
      return `=${value.formula}`;
    }
  }
  return '';
}

function rowsToMarkdownPreview(rows: string[][], maxRows = 60): string {
  const limited = rows.slice(0, maxRows);
  if (limited.length === 0) return '(hoja vacía)';
  const colCount = Math.max(...limited.map((r) => r.length), 1);
  const normalize = (r: string[]) =>
    Array.from({ length: colCount }, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|'));

  const header = normalize(limited[0] ?? []);
  const sep = header.map(() => '---');
  const lines = [`| ${header.join(' | ')} |`, `| ${sep.join(' | ')} |`];
  for (let i = 1; i < limited.length; i += 1) {
    lines.push(`| ${normalize(limited[i] ?? []).join(' | ')} |`);
  }
  if (rows.length > maxRows) {
    lines.push(`... (${rows.length - maxRows} filas adicionales omitidas)`);
  }
  return lines.join('\n');
}

function truncateText(text: string): { text: string; truncated: boolean } {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length <= MAX_EXTRACTED_CHARS) {
    return { text: normalized, truncated: false };
  }
  return {
    text: `${normalized.slice(0, MAX_EXTRACTED_CHARS)}\n\n[Contenido truncado por tamaño]`,
    truncated: true,
  };
}

async function extractDocx(buffer: Buffer): Promise<{ text: string }> {
  const result = await mammoth.extractRawText({ buffer });
  return { text: result.value ?? '' };
}

async function extractXlsx(buffer: Buffer): Promise<{
  text: string;
  sheets: ExtractedSheet[];
}> {
  const workbook = new ExcelJS.Workbook();
  const ab = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
  await workbook.xlsx.load(ab);

  const sheets: ExtractedSheet[] = [];
  const sections: string[] = [];

  workbook.eachSheet((ws) => {
    const rows: string[][] = [];
    let maxCols = 0;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      const count = row.cellCount;
      for (let c = 1; c <= count; c += 1) {
        cells.push(excelCellToString(row.getCell(c).value));
      }
      if (cells.some((c) => c.length > 0)) {
        rows.push(cells);
        maxCols = Math.max(maxCols, cells.length);
      }
    });

    sheets.push({
      name: ws.name,
      rowCount: rows.length,
      colCount: maxCols,
      previewRows: rows.slice(0, 20),
    });
    sections.push(`## Hoja: ${ws.name}\n${rowsToMarkdownPreview(rows)}`);
  });

  return { text: sections.join('\n\n'), sheets };
}

function extractCsv(buffer: Buffer): {
  text: string;
  sheets: ExtractedSheet[];
} {
  const rows = parseCsvRows(buffer.toString('utf8'));
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const sheet: ExtractedSheet = {
    name: 'CSV',
    rowCount: rows.length,
    colCount: maxCols,
    previewRows: rows.slice(0, 20),
  };
  return { text: rowsToMarkdownPreview(rows), sheets: [sheet] };
}

async function extractPptx(buffer: Buffer): Promise<{
  text: string;
  slides: ExtractedSlide[];
}> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(name);
      return m ? { name, index: Number.parseInt(m[1] ?? '0', 10) } : null;
    })
    .filter((item): item is { name: string; index: number } => item !== null)
    .sort((a, b) => a.index - b.index);

  const slides: ExtractedSlide[] = [];
  const sections: string[] = [];

  for (const entry of slideEntries) {
    const file = zip.file(entry.name);
    if (!file) continue;
    const xml = await file.async('string');

    const paragraphs: string[] = [];
    const pMatches = xml.match(/<a:p[\s\S]*?<\/a:p>/g) ?? [];
    for (const pXml of pMatches) {
      const runs = Array.from(pXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map(
        (m) => decodeXmlEntities(m[1] ?? ''),
      );
      const line = runs.join('').trim();
      if (line) paragraphs.push(line);
    }

    const slideText = paragraphs.join('\n');
    slides.push({ index: entry.index, text: slideText });
    sections.push(`## Diapositiva ${entry.index}\n${slideText || '(sin texto)'}`);
  }

  return { text: sections.join('\n\n'), slides };
}

async function extractPdf(buffer: Buffer): Promise<{
  text: string;
  pageCount: number;
}> {
  const parser = new PDFParse({ data: buffer });
  try {
    const res = await parser.getText();
    return {
      text: res.text ?? '',
      pageCount: res.pages?.length ?? res.total ?? 0,
    };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

export async function extractDocumentFromBase64(
  req: ExtractDocumentRequest,
): Promise<ExtractDocumentResponse> {
  const format = detectDocumentFormat(req.fileName, req.mimeType);
  if (!format) {
    throw new DocumentExtractError(
      'Formato no soportado. Usa .docx, .xlsx, .csv, .pptx o .pdf.',
      400,
    );
  }

  const buffer = decodeBase64Safely(req.contentBase64);
  let rawText = '';
  let pageCount: number | undefined;
  let sheets: ExtractedSheet[] | undefined;
  let slides: ExtractedSlide[] | undefined;

  switch (format) {
    case 'docx': {
      const out = await extractDocx(buffer);
      rawText = out.text;
      break;
    }
    case 'xlsx': {
      const out = await extractXlsx(buffer);
      rawText = out.text;
      sheets = out.sheets;
      break;
    }
    case 'csv': {
      const out = extractCsv(buffer);
      rawText = out.text;
      sheets = out.sheets;
      break;
    }
    case 'pptx': {
      const out = await extractPptx(buffer);
      rawText = out.text;
      slides = out.slides;
      break;
    }
    case 'pdf': {
      const out = await extractPdf(buffer);
      rawText = out.text;
      pageCount = out.pageCount;
      break;
    }
  }

  const { text, truncated } = truncateText(rawText);
  return {
    fileName: req.fileName,
    format,
    sizeBytes: buffer.length,
    text,
    charCount: text.length,
    truncated,
    ...(pageCount !== undefined ? { pageCount } : {}),
    ...(sheets ? { sheets } : {}),
    ...(slides ? { slides } : {}),
  };
}
