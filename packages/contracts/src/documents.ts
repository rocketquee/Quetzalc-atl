import { z } from 'zod';

export const OfficeExtractFormatSchema = z.enum([
  'docx',
  'xlsx',
  'csv',
  'pptx',
  'pdf',
]);
export type OfficeExtractFormat = z.infer<typeof OfficeExtractFormatSchema>;

export const OfficeGenerateFormatSchema = z.enum([
  'docx',
  'xlsx',
  'pdf',
  'pptx',
]);
export type OfficeGenerateFormat = z.infer<typeof OfficeGenerateFormatSchema>;

export const ExtractDocumentRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  fileName: z.string().min(1).max(260),
  mimeType: z.string().max(160).optional(),
  contentBase64: z.string().min(1),
});
export type ExtractDocumentRequest = z.infer<
  typeof ExtractDocumentRequestSchema
>;

export const ExtractedSheetSchema = z.object({
  name: z.string(),
  rowCount: z.number().int().nonnegative(),
  colCount: z.number().int().nonnegative(),
  previewRows: z.array(z.array(z.string())),
});
export type ExtractedSheet = z.infer<typeof ExtractedSheetSchema>;

export const ExtractedSlideSchema = z.object({
  index: z.number().int().positive(),
  text: z.string(),
});
export type ExtractedSlide = z.infer<typeof ExtractedSlideSchema>;

export const ExtractDocumentResponseSchema = z.object({
  fileName: z.string(),
  format: OfficeExtractFormatSchema,
  sizeBytes: z.number().int().nonnegative(),
  text: z.string(),
  charCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  pageCount: z.number().int().nonnegative().optional(),
  sheets: z.array(ExtractedSheetSchema).optional(),
  slides: z.array(ExtractedSlideSchema).optional(),
});
export type ExtractDocumentResponse = z.infer<
  typeof ExtractDocumentResponseSchema
>;

export const DocumentTableSchema = z.object({
  headers: z.array(z.string()).min(1),
  rows: z.array(z.array(z.string())),
});
export type DocumentTable = z.infer<typeof DocumentTableSchema>;

export const DocumentSectionSchema = z.object({
  heading: z.string().optional(),
  body: z.string().optional(),
  bullets: z.array(z.string()).optional(),
  table: DocumentTableSchema.optional(),
});
export type DocumentSection = z.infer<typeof DocumentSectionSchema>;

export const SpreadsheetFormulaSchema = z.object({
  cell: z.string().min(2).max(16),
  formula: z.string().min(1).max(500),
});
export type SpreadsheetFormula = z.infer<typeof SpreadsheetFormulaSchema>;

export const SpreadsheetSheetSchema = z.object({
  name: z.string().min(1).max(31),
  headers: z.array(z.string()).min(1),
  rows: z.array(z.array(z.union([z.string(), z.number(), z.null()]))),
  formulas: z.array(SpreadsheetFormulaSchema).optional(),
});
export type SpreadsheetSheet = z.infer<typeof SpreadsheetSheetSchema>;

export const PresentationSlideSchema = z.object({
  title: z.string().min(1).max(180),
  bullets: z.array(z.string()).optional(),
  notes: z.string().optional(),
  table: DocumentTableSchema.optional(),
});
export type PresentationSlide = z.infer<typeof PresentationSlideSchema>;

export const GenerateDocumentRequestSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  format: OfficeGenerateFormatSchema,
  title: z.string().min(1).max(180),
  subtitle: z.string().max(300).optional(),
  markdown: z.string().max(100_000).optional(),
  sections: z.array(DocumentSectionSchema).optional(),
  sheets: z.array(SpreadsheetSheetSchema).optional(),
  slides: z.array(PresentationSlideSchema).optional(),
});
export type GenerateDocumentRequest = z.infer<
  typeof GenerateDocumentRequestSchema
>;
