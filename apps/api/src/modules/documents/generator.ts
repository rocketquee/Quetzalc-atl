import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import PptxGenJSModule from 'pptxgenjs';
import type {
  DocumentSection,
  GenerateDocumentRequest,
  OfficeGenerateFormat,
  PresentationSlide,
  SpreadsheetSheet,
} from '@quetzalcoatl/contracts';
import {
  parseMarkdownToSections,
  parseMarkdownToSheets,
  parseMarkdownToSlides,
  sanitizeSheetName,
} from './markdown-to-doc.js';

export const OFFICE_MIME_TYPES: Record<OfficeGenerateFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const PALETTE = {
  obsidian: '0B1215',
  obsidianRgb: rgb(11 / 255, 18 / 255, 21 / 255),
  jade: '0D9488',
  jadeDark: '0F766E',
  jadeRgb: rgb(13 / 255, 148 / 255, 136 / 255),
  jadeTint: 'F0FDFA',
  turquoise: '06B6D4',
  gold: 'F59E0B',
  goldRgb: rgb(245 / 255, 158 / 255, 11 / 255),
  ink: '0F1C20',
  inkRgb: rgb(15 / 255, 28 / 255, 32 / 255),
  muted: '43565C',
  mutedRgb: rgb(67 / 255, 86 / 255, 92 / 255),
  border: 'DCE4E2',
  borderRgb: rgb(220 / 255, 228 / 255, 226 / 255),
  rowAlt: 'F4F7F6',
  rowAltRgb: rgb(244 / 255, 247 / 255, 246 / 255),
};

export function sanitizeFileName(rawTitle: string, format: OfficeGenerateFormat): string {
  const slug = rawTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 64);
  return `${slug || 'quetzalcoatl-document'}.${format}`;
}

function normalizeSections(req: GenerateDocumentRequest): DocumentSection[] {
  if (req.sections && req.sections.length > 0) return req.sections;
  if (req.markdown && req.markdown.trim().length > 0) {
    return parseMarkdownToSections(req.markdown);
  }
  return [
    {
      heading: 'Resumen',
      body: req.subtitle || 'Documento generado desde Quetzalcóatl.',
    },
  ];
}

function normalizeSheets(req: GenerateDocumentRequest): SpreadsheetSheet[] {
  if (req.sheets && req.sheets.length > 0) {
    const used = new Set<string>();
    return req.sheets.map((s, idx) => {
      let name = sanitizeSheetName(s.name, `Hoja ${idx + 1}`);
      if (used.has(name.toLowerCase())) {
        name = sanitizeSheetName(`${name.slice(0, 27)} ${idx + 1}`, `Hoja ${idx + 1}`);
      }
      used.add(name.toLowerCase());
      return { ...s, name };
    });
  }
  if (req.markdown && req.markdown.trim().length > 0) {
    return parseMarkdownToSheets(req.markdown, req.title);
  }
  if (req.sections && req.sections.length > 0) {
    const mdTables = req.sections
      .filter((s) => s.table)
      .map((s, idx) => ({
        name: sanitizeSheetName(s.heading || `Tabla ${idx + 1}`, `Tabla ${idx + 1}`),
        headers: s.table?.headers ?? ['Columna'],
        rows: s.table?.rows ?? [],
      }));
    if (mdTables.length > 0) return mdTables;
    return [
      {
        name: sanitizeSheetName(req.title, 'Resumen'),
        headers: ['Sección', 'Contenido'],
        rows: req.sections.map((s) => [
          s.heading || req.title,
          [s.body, ...(s.bullets ?? [])].filter(Boolean).join(' · '),
        ]),
      },
    ];
  }
  return [
    {
      name: sanitizeSheetName(req.title, 'Resumen'),
      headers: ['Título', 'Detalle'],
      rows: [[req.title, req.subtitle || 'Libro generado por Quetzalcóatl']],
    },
  ];
}

function normalizeSlides(req: GenerateDocumentRequest): PresentationSlide[] {
  if (req.slides && req.slides.length > 0) return req.slides;
  if (req.markdown && req.markdown.trim().length > 0) {
    return parseMarkdownToSlides(req.markdown, req.title);
  }
  if (req.sections && req.sections.length > 0) {
    return req.sections.map((s) => ({
      title: s.heading || req.title,
      bullets: [
        ...(s.body ? s.body.split(/\n+/).filter(Boolean) : []),
        ...(s.bullets ?? []),
      ],
      table: s.table,
    }));
  }
  return [
    {
      title: req.title,
      bullets: [req.subtitle || 'Presentación generada por Quetzalcóatl.'],
    },
  ];
}

// --- Word (.docx) ---
async function buildDocx(req: GenerateDocumentRequest): Promise<Buffer> {
  const sections = normalizeSections(req);
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: 'QUETZALCÓATL · DOCUMENTO',
          bold: true,
          size: 18,
          color: PALETTE.jade,
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: req.subtitle ? 120 : 280 },
      children: [
        new TextRun({
          text: req.title,
          bold: true,
          size: 40,
          color: PALETTE.obsidian,
        }),
      ],
    }),
  ];

  if (req.subtitle) {
    children.push(
      new Paragraph({
        spacing: { after: 280 },
        children: [
          new TextRun({
            text: req.subtitle,
            italics: true,
            size: 22,
            color: PALETTE.muted,
          }),
        ],
      }),
    );
  }

  for (const section of sections) {
    if (section.heading) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
          border: {
            bottom: {
              style: BorderStyle.SINGLE,
              size: 6,
              color: PALETTE.jade,
            },
          },
          children: [
            new TextRun({
              text: section.heading,
              bold: true,
              size: 28,
              color: PALETTE.jadeDark,
            }),
          ],
        }),
      );
    }

    if (section.body) {
      for (const para of section.body.split(/\n{2,}/)) {
        const cleaned = para.trim();
        if (!cleaned) continue;
        children.push(
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: cleaned,
                size: 22,
                color: PALETTE.ink,
              }),
            ],
          }),
        );
      }
    }

    for (const bullet of section.bullets ?? []) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: bullet,
              size: 22,
              color: PALETTE.ink,
            }),
          ],
        }),
      );
    }

    if (section.table && section.table.headers.length > 0) {
      const headerRow = new TableRow({
        tableHeader: true,
        children: section.table.headers.map(
          (header) =>
            new TableCell({
              shading: { fill: PALETTE.obsidian, type: ShadingType.CLEAR },
              margins: { top: 100, bottom: 100, left: 120, right: 120 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: header,
                      bold: true,
                      size: 20,
                      color: 'FFFFFF',
                    }),
                  ],
                }),
              ],
            }),
        ),
      });

      const bodyRows = section.table.rows.map(
        (row, rIdx) =>
          new TableRow({
            children: section.table!.headers.map(
              (_, cIdx) =>
                new TableCell({
                  shading: {
                    fill: rIdx % 2 === 1 ? PALETTE.rowAlt : 'FFFFFF',
                    type: ShadingType.CLEAR,
                  },
                  margins: { top: 80, bottom: 80, left: 120, right: 120 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: row[cIdx] ?? '',
                          size: 20,
                          color: PALETTE.ink,
                        }),
                      ],
                    }),
                  ],
                }),
            ),
          }),
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...bodyRows],
        }),
      );
      children.push(new Paragraph({ spacing: { after: 160 } }));
    }
  }

  const doc = new Document({
    creator: 'Quetzalcóatl',
    title: req.title,
    description: req.subtitle ?? 'Documento generado por Quetzalcóatl',
    sections: [{ children }],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

// --- Excel (.xlsx) ---
async function buildXlsx(req: GenerateDocumentRequest): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Quetzalcóatl';
  workbook.created = new Date();

  const sheets = normalizeSheets(req);
  for (const sheetSpec of sheets) {
    const ws = workbook.addWorksheet(sheetSpec.name, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    const headerRow = ws.addRow(sheetSpec.headers);
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: `FF${PALETTE.obsidian}` },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
      cell.border = {
        bottom: { style: 'medium', color: { argb: `FF${PALETTE.jade}` } },
      };
    });

    sheetSpec.rows.forEach((rowValues, rIdx) => {
      const padded = sheetSpec.headers.map((_, cIdx) => rowValues[cIdx] ?? null);
      const row = ws.addRow(padded);
      row.eachCell((cell) => {
        cell.font = { color: { argb: `FF${PALETTE.ink}` }, size: 10 };
        if (rIdx % 2 === 1) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: `FF${PALETTE.rowAlt}` },
          };
        }
        cell.alignment = { vertical: 'top', wrapText: true };
        cell.border = {
          bottom: { style: 'thin', color: { argb: `FF${PALETTE.border}` } },
        };
      });
    });

    for (const f of sheetSpec.formulas ?? []) {
      const cleanFormula = f.formula.startsWith('=')
        ? f.formula.slice(1)
        : f.formula;
      ws.getCell(f.cell).value = { formula: cleanFormula };
    }

    // Auto-width per column (clamped)
    sheetSpec.headers.forEach((header, cIdx) => {
      let maxLen = header.length;
      for (const r of sheetSpec.rows) {
        const val = r[cIdx];
        if (val !== null && val !== undefined) {
          maxLen = Math.max(maxLen, String(val).slice(0, 60).length);
        }
      }
      ws.getColumn(cIdx + 1).width = Math.min(48, Math.max(12, maxLen + 4));
    });

    if (sheetSpec.headers.length > 0 && sheetSpec.rows.length > 0) {
      ws.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: sheetSpec.headers.length },
      };
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

// --- PDF (.pdf) ---
function toWinAnsiSafe(input: string): string {
  const normalized = input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-');
  let out = '';
  for (const ch of normalized) {
    const code = ch.charCodeAt(0);
    if (
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff)
    ) {
      out += ch;
    }
  }
  return out;
}

function wrapText(
  text: string,
  maxWidth: number,
  font: { widthOfTextAtSize(t: string, s: number): number },
  fontSize: number,
): string[] {
  const safe = toWinAnsiSafe(text);
  const words = safe.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = words[0] ?? '';

  for (let i = 1; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const candidate = `${line} ${word}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines;
}

async function buildPdf(req: GenerateDocumentRequest): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(req.title));
  pdfDoc.setAuthor('Quetzalcóatl');
  pdfDoc.setCreator('Quetzalcóatl AI Control Plane');

  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  // Header banner
  page.drawRectangle({
    x: 0,
    y: pageHeight - 106,
    width: pageWidth,
    height: 106,
    color: PALETTE.obsidianRgb,
  });
  page.drawRectangle({
    x: 0,
    y: pageHeight - 110,
    width: pageWidth,
    height: 4,
    color: PALETTE.jadeRgb,
  });
  page.drawText('QUETZALCOATL', {
    x: margin,
    y: pageHeight - 34,
    size: 10,
    font: boldFont,
    color: PALETTE.goldRgb,
  });
  page.drawText(toWinAnsiSafe(req.title).slice(0, 72), {
    x: margin,
    y: pageHeight - 62,
    size: 20,
    font: boldFont,
    color: rgb(1, 1, 1),
  });
  if (req.subtitle) {
    page.drawText(toWinAnsiSafe(req.subtitle).slice(0, 96), {
      x: margin,
      y: pageHeight - 86,
      size: 11,
      font: regularFont,
      color: rgb(0.75, 0.85, 0.86),
    });
  }

  y = pageHeight - 138;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const sections = normalizeSections(req);
  for (const section of sections) {
    if (section.heading) {
      ensureSpace(34);
      y -= 8;
      page.drawText(toWinAnsiSafe(section.heading), {
        x: margin,
        y,
        size: 14,
        font: boldFont,
        color: PALETTE.jadeRgb,
      });
      y -= 6;
      page.drawLine({
        start: { x: margin, y },
        end: { x: pageWidth - margin, y },
        thickness: 1,
        color: PALETTE.borderRgb,
      });
      y -= 16;
    }

    if (section.body) {
      for (const para of section.body.split(/\n+/)) {
        const lines = wrapText(para, contentWidth, regularFont, 10.5);
        for (const line of lines) {
          ensureSpace(16);
          page.drawText(line, {
            x: margin,
            y,
            size: 10.5,
            font: regularFont,
            color: PALETTE.inkRgb,
          });
          y -= 15;
        }
        y -= 5;
      }
    }

    for (const bullet of section.bullets ?? []) {
      const lines = wrapText(bullet, contentWidth - 16, regularFont, 10.5);
      lines.forEach((line, idx) => {
        ensureSpace(16);
        if (idx === 0) {
          page.drawText('-', {
            x: margin + 2,
            y,
            size: 10.5,
            font: boldFont,
            color: PALETTE.jadeRgb,
          });
        }
        page.drawText(line, {
          x: margin + 14,
          y,
          size: 10.5,
          font: regularFont,
          color: PALETTE.inkRgb,
        });
        y -= 15;
      });
      y -= 2;
    }

    if (section.table && section.table.headers.length > 0) {
      const colCount = section.table.headers.length;
      const colWidth = contentWidth / colCount;
      const rowHeight = 20;

      ensureSpace(rowHeight * 2);
      page.drawRectangle({
        x: margin,
        y: y - rowHeight + 5,
        width: contentWidth,
        height: rowHeight,
        color: PALETTE.obsidianRgb,
      });
      section.table.headers.forEach((h, cIdx) => {
        const label = toWinAnsiSafe(h).slice(0, 26);
        page.drawText(label, {
          x: margin + cIdx * colWidth + 6,
          y: y - 9,
          size: 9,
          font: boldFont,
          color: rgb(1, 1, 1),
        });
      });
      y -= rowHeight;

      section.table.rows.forEach((row, rIdx) => {
        ensureSpace(rowHeight);
        if (rIdx % 2 === 1) {
          page.drawRectangle({
            x: margin,
            y: y - rowHeight + 5,
            width: contentWidth,
            height: rowHeight,
            color: PALETTE.rowAltRgb,
          });
        }
        section.table!.headers.forEach((_, cIdx) => {
          const val = toWinAnsiSafe(row[cIdx] ?? '').slice(0, 30);
          page.drawText(val, {
            x: margin + cIdx * colWidth + 6,
            y: y - 9,
            size: 9,
            font: regularFont,
            color: PALETTE.inkRgb,
          });
        });
        y -= rowHeight;
      });
      y -= 12;
    }
  }

  // Footer page numbers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(`Quetzalcoatl  |  Pagina ${idx + 1} de ${pages.length}`, {
      x: margin,
      y: 24,
      size: 8.5,
      font: regularFont,
      color: PALETTE.mutedRgb,
    });
  });

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

// --- PowerPoint (.pptx) ---
type PptxConstructor = new () => {
  layout: string;
  author: string;
  title: string;
  subject: string;
  addSlide: () => {
    background: { color: string };
    addShape: (shape: string, opts: Record<string, unknown>) => void;
    addText: (text: unknown, opts: Record<string, unknown>) => void;
    addTable: (rows: unknown[][], opts: Record<string, unknown>) => void;
    addNotes: (notes: string) => void;
  };
  write: (opts: { outputType: 'nodebuffer' }) => Promise<Buffer | Uint8Array | ArrayBuffer | string>;
};

function resolvePptxConstructor(): PptxConstructor {
  const mod = PptxGenJSModule as unknown as { default?: PptxConstructor } & PptxConstructor;
  return mod.default ?? mod;
}

async function buildPptx(req: GenerateDocumentRequest): Promise<Buffer> {
  const PptxGenJS = resolvePptxConstructor();
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Quetzalcóatl';
  pptx.title = req.title;
  pptx.subject = req.subtitle ?? 'Presentación generada por Quetzalcóatl';

  // Cover slide
  const cover = pptx.addSlide();
  cover.background = { color: PALETTE.obsidian };
  cover.addShape('rect', {
    x: 0,
    y: 0,
    w: 13.33,
    h: 0.14,
    fill: { color: PALETTE.jade },
  });
  cover.addShape('rect', {
    x: 0.85,
    y: 2.1,
    w: 0.9,
    h: 0.08,
    fill: { color: PALETTE.gold },
  });
  cover.addText('QUETZALCÓATL', {
    x: 0.85,
    y: 1.6,
    w: 8,
    h: 0.4,
    fontSize: 13,
    bold: true,
    color: PALETTE.turquoise,
  });
  cover.addText(req.title, {
    x: 0.85,
    y: 2.35,
    w: 11.4,
    h: 1.6,
    fontSize: 38,
    bold: true,
    color: 'FFFFFF',
  });
  if (req.subtitle) {
    cover.addText(req.subtitle, {
      x: 0.85,
      y: 4.1,
      w: 10.5,
      h: 0.8,
      fontSize: 18,
      color: 'B5CCCE',
    });
  }

  // Content slides
  const slides = normalizeSlides(req);
  for (const slideSpec of slides) {
    const slide = pptx.addSlide();
    slide.background = { color: 'F6F9F9' };
    slide.addShape('rect', {
      x: 0,
      y: 0,
      w: 13.33,
      h: 0.09,
      fill: { color: PALETTE.jade },
    });
    slide.addText(slideSpec.title, {
      x: 0.75,
      y: 0.45,
      w: 11.8,
      h: 0.7,
      fontSize: 26,
      bold: true,
      color: PALETTE.obsidian,
    });

    if (slideSpec.notes) {
      slide.addNotes(slideSpec.notes);
    }

    let currentY = 1.35;
    if (slideSpec.bullets && slideSpec.bullets.length > 0) {
      const bulletRuns = slideSpec.bullets.map((b) => ({
        text: b,
        options: { bullet: true, breakLine: true, fontSize: 16, color: PALETTE.ink },
      }));
      slide.addText(bulletRuns, {
        x: 0.85,
        y: currentY,
        w: 11.5,
        h: slideSpec.table ? 2.2 : 5.2,
        valign: 'top',
      });
      currentY += 2.3;
    }

    if (slideSpec.table && slideSpec.table.headers.length > 0) {
      const headerRow = slideSpec.table.headers.map((h) => ({
        text: h,
        options: {
          bold: true,
          color: 'FFFFFF',
          fill: { color: PALETTE.obsidian },
          fontSize: 12,
        },
      }));
      const bodyRows = slideSpec.table.rows.slice(0, 10).map((row, rIdx) =>
        slideSpec.table!.headers.map((_, cIdx) => ({
          text: row[cIdx] ?? '',
          options: {
            color: PALETTE.ink,
            fill: { color: rIdx % 2 === 1 ? PALETTE.rowAlt : 'FFFFFF' },
            fontSize: 11,
          },
        })),
      );
      slide.addTable([headerRow, ...bodyRows], {
        x: 0.75,
        y: currentY,
        w: 11.8,
        border: { type: 'solid', color: PALETTE.border, pt: 1 },
      });
    }
  }

  const out = await pptx.write({ outputType: 'nodebuffer' });
  if (Buffer.isBuffer(out)) return out;
  if (out instanceof Uint8Array) return Buffer.from(out);
  if (out instanceof ArrayBuffer) return Buffer.from(new Uint8Array(out));
  return Buffer.from(out, 'binary');
}

export async function generateOfficeDocument(req: GenerateDocumentRequest): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  format: OfficeGenerateFormat;
}> {
  let buffer: Buffer;
  switch (req.format) {
    case 'docx':
      buffer = await buildDocx(req);
      break;
    case 'xlsx':
      buffer = await buildXlsx(req);
      break;
    case 'pdf':
      buffer = await buildPdf(req);
      break;
    case 'pptx':
      buffer = await buildPptx(req);
      break;
  }

  return {
    buffer,
    fileName: sanitizeFileName(req.title, req.format),
    mimeType: OFFICE_MIME_TYPES[req.format],
    format: req.format,
  };
}
