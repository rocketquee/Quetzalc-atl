import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  AuthSessionResponse,
  ExtractDocumentResponse,
} from '@quetzalcoatl/contracts';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { InMemoryDataStore } from './store/memory-store.js';

async function loginAs(
  app: FastifyInstance,
  email: string,
): Promise<AuthSessionResponse> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/dev-login',
    payload: { email, displayName: 'Docs Tester', provider: 'google', preferredRole: 'owner' },
  });
  return res.json() as AuthSessionResponse;
}

const SAMPLE_MARKDOWN = `# Resumen Ejecutivo

Quetzalcoatl consolida el flujo colaborativo del equipo.

- Seguridad primero
- Documentos reales

| Modulo | Estado | Avance |
| --- | --- | --- |
| Chat Maestro | Listo | 100 |
| Office Suite | Activo | 95 |
`;

describe('Office documents suite (.docx, .xlsx, .csv, .pptx, .pdf)', () => {
  it('generates real binary files with magic headers and extracts them back via round-trip', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });
    const owner = await loginAs(app, 'docs@quetzalcoatl.dev');
    const authHeader = { authorization: `Bearer ${owner.accessToken}` };

    // 1. Word (.docx)
    const docxGen = await app.inject({
      method: 'POST',
      url: '/api/documents/generate',
      headers: authHeader,
      payload: {
        format: 'docx',
        title: 'Informe Q4',
        subtitle: 'Analisis operativo',
        markdown: SAMPLE_MARKDOWN,
      },
    });
    expect(docxGen.statusCode).toBe(200);
    expect(docxGen.headers['content-type']).toContain('wordprocessingml');
    expect(docxGen.headers['content-disposition']).toContain('informe-q4.docx');
    const docxBuf = docxGen.rawPayload;
    expect(docxBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');

    const docxExt = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: authHeader,
      payload: {
        fileName: 'informe-q4.docx',
        contentBase64: docxBuf.toString('base64'),
      },
    });
    expect(docxExt.statusCode).toBe(200);
    const docxData = docxExt.json() as ExtractDocumentResponse;
    expect(docxData.format).toBe('docx');
    expect(docxData.text).toContain('Informe Q4');
    expect(docxData.text).toContain('Chat Maestro');

    // 2. Excel (.xlsx)
    const xlsxGen = await app.inject({
      method: 'POST',
      url: '/api/documents/generate',
      headers: authHeader,
      payload: {
        format: 'xlsx',
        title: 'Presupuesto',
        sheets: [
          {
            name: 'KPIs',
            headers: ['Concepto', 'Monto'],
            rows: [
              ['Infra', 100],
              ['Modelos', 250],
              ['Total', null],
            ],
            formulas: [{ cell: 'B4', formula: 'SUM(B2:B3)' }],
          },
        ],
      },
    });
    expect(xlsxGen.statusCode).toBe(200);
    expect(xlsxGen.headers['content-type']).toContain('spreadsheetml');
    const xlsxBuf = xlsxGen.rawPayload;
    expect(xlsxBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');

    const xlsxExt = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: authHeader,
      payload: {
        fileName: 'presupuesto.xlsx',
        contentBase64: xlsxBuf.toString('base64'),
      },
    });
    expect(xlsxExt.statusCode).toBe(200);
    const xlsxData = xlsxExt.json() as ExtractDocumentResponse;
    expect(xlsxData.format).toBe('xlsx');
    expect(xlsxData.sheets?.[0]?.name).toBe('KPIs');
    expect(xlsxData.text).toContain('Infra');
    expect(xlsxData.text).toContain('=SUM(B2:B3)');

    // 3. PowerPoint (.pptx)
    const pptxGen = await app.inject({
      method: 'POST',
      url: '/api/documents/generate',
      headers: authHeader,
      payload: {
        format: 'pptx',
        title: 'Roadmap Ejecutivo',
        subtitle: 'Presentacion Trimestral',
        slides: [
          {
            title: 'Prioridades',
            bullets: ['Estabilidad en Render', 'Chats persistentes'],
          },
        ],
      },
    });
    expect(pptxGen.statusCode).toBe(200);
    expect(pptxGen.headers['content-type']).toContain('presentationml');
    const pptxBuf = pptxGen.rawPayload;
    expect(pptxBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');

    const pptxExt = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: authHeader,
      payload: {
        fileName: 'roadmap.pptx',
        contentBase64: pptxBuf.toString('base64'),
      },
    });
    expect(pptxExt.statusCode).toBe(200);
    const pptxData = pptxExt.json() as ExtractDocumentResponse;
    expect(pptxData.format).toBe('pptx');
    expect(pptxData.slides?.length).toBeGreaterThanOrEqual(2);
    expect(pptxData.text).toContain('Roadmap Ejecutivo');
    expect(pptxData.text).toContain('Estabilidad en Render');

    // 4. PDF (.pdf)
    const pdfGen = await app.inject({
      method: 'POST',
      url: '/api/documents/generate',
      headers: authHeader,
      payload: {
        format: 'pdf',
        title: 'Reporte Tecnico',
        subtitle: 'Estado del sistema',
        markdown: SAMPLE_MARKDOWN,
      },
    });
    expect(pdfGen.statusCode).toBe(200);
    expect(pdfGen.headers['content-type']).toBe('application/pdf');
    const pdfBuf = pdfGen.rawPayload;
    expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const pdfExt = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: authHeader,
      payload: {
        fileName: 'reporte.pdf',
        contentBase64: pdfBuf.toString('base64'),
      },
    });
    expect(pdfExt.statusCode).toBe(200);
    const pdfData = pdfExt.json() as ExtractDocumentResponse;
    expect(pdfData.format).toBe('pdf');
    expect(pdfData.pageCount).toBeGreaterThanOrEqual(1);
    expect(pdfData.text).toContain('Reporte Tecnico');
    expect(pdfData.text).toContain('Chat Maestro');

    // 5. CSV
    const csvContent = 'Nombre,Rol\n"Ana, Lopez",owner\nLuis,member\n';
    const csvExt = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: authHeader,
      payload: {
        fileName: 'equipo.csv',
        contentBase64: Buffer.from(csvContent, 'utf8').toString('base64'),
      },
    });
    expect(csvExt.statusCode).toBe(200);
    const csvData = csvExt.json() as ExtractDocumentResponse;
    expect(csvData.format).toBe('csv');
    expect(csvData.sheets?.[0]?.rowCount).toBe(3);
    expect(csvData.text).toContain('Ana, Lopez');
  });

  it('enforces auth (401), unsupported format (400), and 10 MB limit (413)', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });
    const owner = await loginAs(app, 'limits@quetzalcoatl.dev');

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      payload: { fileName: 'a.pdf', contentBase64: Buffer.from('abc').toString('base64') },
    });
    expect(unauth.statusCode).toBe(401);

    const badExt = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { fileName: 'script.exe', contentBase64: Buffer.from('abc').toString('base64') },
    });
    expect(badExt.statusCode).toBe(400);

    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1, 65).toString('base64');
    const tooBig = await app.inject({
      method: 'POST',
      url: '/api/documents/extract',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { fileName: 'huge.pdf', contentBase64: oversized },
    });
    expect(tooBig.statusCode).toBe(413);
  });
});
