import { ExtractedPage } from './pdf';

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number;
  content: string;
  tokenCount: number;
}

export interface ChunkOptions {
  chunkSize?: number;
  chunkOverlap?: number;
}

const DEFAULT_CHUNK_SIZE = 1100;
const DEFAULT_CHUNK_OVERLAP = 180;

/**
 * Rough token estimate (~4 characters per token for English text).
 */
export function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Finds a clean split boundary near the end of a window so sentences/words aren't cut mid-way.
 */
function findSplitIndex(text: string, start: number, maxEnd: number, minEnd: number): number {
  const window = text.slice(start, maxEnd);
  const minOffset = Math.max(0, minEnd - start);

  const separators = ['\n\n', '\n', '. ', '! ', '? ', ' '];
  for (const sep of separators) {
    const idx = window.lastIndexOf(sep);
    if (idx >= minOffset) {
      return start + idx + sep.length;
    }
  }

  return maxEnd;
}

/**
 * Splits extracted PDF pages into overlapping chunks while preserving page numbers.
 */
export function chunkPages(
  pages: ExtractedPage[],
  options: ChunkOptions = {},
): TextChunk[] {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const chunkOverlap = options.chunkOverlap ?? DEFAULT_CHUNK_OVERLAP;

  if (chunkSize <= 0) {
    throw new Error('chunkSize must be greater than 0');
  }
  if (chunkOverlap < 0 || chunkOverlap >= chunkSize) {
    throw new Error('chunkOverlap must be >= 0 and less than chunkSize');
  }

  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;

    if (text.length <= chunkSize) {
      chunks.push({
        chunkIndex,
        pageNumber: page.pageNumber,
        content: text,
        tokenCount: estimateTokenCount(text),
      });
      chunkIndex += 1;
      continue;
    }

    let start = 0;
    while (start < text.length) {
      const maxEnd = Math.min(start + chunkSize, text.length);
      const minEnd = start + Math.floor(chunkSize * 0.6);
      const end =
        maxEnd < text.length
          ? findSplitIndex(text, start, maxEnd, minEnd)
          : maxEnd;

      const content = text.slice(start, end).trim();
      if (content.length > 0) {
        chunks.push({
          chunkIndex,
          pageNumber: page.pageNumber,
          content,
          tokenCount: estimateTokenCount(content),
        });
        chunkIndex += 1;
      }

      if (end >= text.length) {
        break;
      }

      const rawNextStart = end - chunkOverlap;
      // Guarantee forward progress even on long unbroken tokens
      start = rawNextStart > start ? rawNextStart : end;
    }
  }

  return chunks;
}
