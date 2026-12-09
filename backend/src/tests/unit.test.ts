import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRetryDelayMs } from '../providers/gemini.client';
import { normalizeUnitVector } from '../providers/gemini.embedding';
import {
  buildGeminiRequestPayload,
  extractCandidateText,
} from '../providers/gemini.llm';
import { chunkPages } from '../utils/chunker';
import { signAccessToken, verifyAccessToken } from '../utils/jwt';
import { computeFileHash, hasPdfMagicBytes } from '../utils/pdf';
import { buildRagPrompt } from '../utils/ragPrompt';

describe('chunkPages', () => {
  it('splits long text into overlapping chunks while preserving page numbers', () => {
    const longParagraph =
      'Employees receive 20 days of paid annual vacation each year. Unused days carry over up to 5 days. '.repeat(
        8,
      );
    const chunks = chunkPages(
      [
        { pageNumber: 1, text: longParagraph },
        { pageNumber: 2, text: 'Remote work stipends cover ergonomic chairs.' },
      ],
      { chunkSize: 250, chunkOverlap: 50 },
    );

    assert.ok(chunks.length > 2);
    assert.equal(chunks[0].pageNumber, 1);
    assert.equal(chunks[chunks.length - 1].pageNumber, 2);
    assert.equal(
      chunks.every((c, idx) => c.chunkIndex === idx),
      true,
    );
    assert.equal(
      chunks.every((c) => c.tokenCount > 0),
      true,
    );
  });

  it('throws when chunkOverlap is >= chunkSize', () => {
    assert.throws(() =>
      chunkPages([{ pageNumber: 1, text: 'hello' }], {
        chunkSize: 100,
        chunkOverlap: 100,
      }),
    );
  });
});

describe('PDF utilities', () => {
  it('validates %PDF- magic bytes and computes deterministic SHA-256 hashes', () => {
    assert.equal(hasPdfMagicBytes(Buffer.from('%PDF-1.4\n...')), true);
    assert.equal(
      hasPdfMagicBytes(Buffer.from('plain text masquerading as pdf')),
      false,
    );
    assert.equal(hasPdfMagicBytes(Buffer.from('')), false);

    const h1 = computeFileHash(Buffer.from('zentra-doc'));
    const h2 = computeFileHash(Buffer.from('zentra-doc'));
    const h3 = computeFileHash(Buffer.from('zentra-doc-2'));
    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
    assert.equal(h1.length, 64);
  });
});

describe('JWT utilities', () => {
  it('signs and verifies user tokens and rejects tampered tokens', () => {
    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'alice@example.com',
      name: 'Alice',
    });

    const verified = verifyAccessToken(token);
    assert.equal(verified.email, 'alice@example.com');
    assert.throws(() => verifyAccessToken(`${token}tampered`));
  });
});

describe('Gemini provider helpers', () => {
  it('normalizes vectors to unit length', () => {
    const normed = normalizeUnitVector([3, 4]);
    assert.ok(Math.abs(Math.hypot(...normed) - 1) < 1e-5);
  });

  it('translates chat messages and filters out internal thought parts', () => {
    const payload = buildGeminiRequestPayload([
      { role: 'system', content: 'Be grounded.' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'Policy?' },
    ]);

    assert.equal(payload.systemInstruction?.parts[0].text, 'Be grounded.');
    assert.deepEqual(
      payload.contents.map((c) => c.role),
      ['user', 'model', 'user'],
    );

    const answer = extractCandidateText({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: 'hidden chain of thought' },
              { text: 'Visible answer.' },
            ],
          },
        },
      ],
    });
    assert.equal(answer, 'Visible answer.');
  });

  it('parses retry delay hints safely within cap', () => {
    const res = new Response('', { status: 429 });
    assert.equal(parseRetryDelayMs(res, 'Please retry in 42.54s', 0), 44040);
    assert.equal(parseRetryDelayMs(res, 'Please retry in 120s', 0), null);
    assert.equal(parseRetryDelayMs(res, 'rate limit', 1), 2000);
  });
});

describe('buildRagPrompt', () => {
  it('wraps excerpts in <source> tags and builds matching citation metadata', () => {
    const { messages, citations } = buildRagPrompt({
      question: 'What is the leave policy?',
      matches: [
        {
          chunkId: 'chunk-1',
          documentId: 'doc-1',
          filename: 'handbook.pdf',
          chunkIndex: 0,
          pageNumber: 3,
          content: 'Employees get 20 paid leave days.',
          similarity: 0.85,
        },
      ],
      history: [{ role: 'user', content: 'Previous question' }],
    });

    assert.equal(messages[0].role, 'system');
    assert.equal(messages[1].content, 'Previous question');
    assert.ok(
      messages[2].content.includes('<source file="handbook.pdf" page="Page 3">'),
    );
    assert.equal(citations.length, 1);
    assert.equal(citations[0].sourceNumber, 1);
    assert.equal(citations[0].pageNumber, 3);
  });
});
