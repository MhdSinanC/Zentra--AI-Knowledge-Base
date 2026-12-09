import crypto from 'crypto';
import { AppError } from '../middleware/errorHandler';

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface PdfExtractionResult {
  pageCount: number;
  pages: ExtractedPage[];
  totalCharacters: number;
}

interface PdfDocumentHandle {
  destroy?: () => Promise<void>;
}

interface UnpdfModule {
  getDocumentProxy: (source: Uint8Array) => Promise<PdfDocumentHandle>;
  extractText: (
    source: PdfDocumentHandle,
    options?: { mergePages?: false },
  ) => Promise<{ totalPages: number; text: string[] }>;
}

const dynamicImport = new Function(
  'specifier',
  'return import(specifier)',
) as (specifier: string) => Promise<UnpdfModule>;

/**
 * Computes a SHA-256 hex digest for deduplicating uploaded files per workspace.
 */
export function computeFileHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Verifies the PDF magic header (%PDF-) to reject disguised non-PDF files.
 */
export function hasPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) {
    return false;
  }
  return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
}

function normalizePageText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Validates a PDF buffer and extracts normalized text page by page.
 */
export async function extractPdfPages(buffer: Buffer): Promise<PdfExtractionResult> {
  if (buffer.length === 0 || !hasPdfMagicBytes(buffer)) {
    throw new AppError(
      400,
      'INVALID_PDF',
      'Uploaded file is not a valid PDF document',
    );
  }

  let pdf: PdfDocumentHandle | null = null;

  try {
    const { getDocumentProxy, extractText } = await dynamicImport('unpdf');
    pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });

    const pageTexts = Array.isArray(text) ? text : [text];
    const pages: ExtractedPage[] = [];
    let totalCharacters = 0;

    for (let i = 0; i < pageTexts.length; i += 1) {
      const cleaned = normalizePageText(pageTexts[i] ?? '');
      if (cleaned.length > 0) {
        pages.push({ pageNumber: i + 1, text: cleaned });
        totalCharacters += cleaned.length;
      }
    }

    if (totalCharacters === 0) {
      throw new AppError(
        422,
        'EMPTY_PDF_TEXT',
        'No readable text found in this PDF. Scanned image-only PDFs are not supported yet.',
      );
    }

    return {
      pageCount: totalPages,
      pages,
      totalCharacters,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(
      400,
      'CORRUPTED_PDF',
      'Could not parse PDF. The file may be corrupted or password-protected.',
    );
  } finally {
    if (pdf && typeof pdf.destroy === 'function') {
      await pdf.destroy().catch(() => undefined);
    }
  }
}
