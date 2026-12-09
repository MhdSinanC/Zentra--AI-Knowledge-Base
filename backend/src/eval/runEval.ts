import fs from 'fs';
import path from 'path';
import { closePool, pool } from '../db/pool';
import { registerUser } from '../services/auth.service';
import { uploadWorkspaceDocument } from '../services/document.service';
import { askWorkspaceQuestion } from '../services/rag.service';

interface EvalDocument {
  filename: string;
  text: string;
}

interface EvalCase {
  id: string;
  category: string;
  question: string;
  expectedFilename: string | null;
  mustContainAny: string[];
  mustNotContain: string[];
  expectCitations: boolean;
}

interface EvalDataset {
  documents: EvalDocument[];
  cases: EvalCase[];
}

/**
 * Generates a valid single-page PDF buffer with line wrapping for evaluation runs.
 */
function buildTextPdf(text: string): Buffer {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current && current.length + 1 + word.length > 70) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);

  const commands = lines.map((line, idx) => {
    const escaped = line
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const move = idx === 0 ? '50 740 Td' : '0 -18 Td';
    return `${move} (${escaped}) Tj`;
  });

  const stream = `BT /F1 11 Tf ${commands.join(' ')} ET`;
  const objects = [
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>endobj',
    '4 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj',
    `5 0 obj<</Length ${Buffer.byteLength(stream, 'ascii')}>>stream\n${stream}\nendstream\nendobj`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += `${obj}\n`;
  }

  const xrefOffset = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(body, 'ascii');
}

async function main(): Promise<void> {
  const datasetPath = path.resolve(__dirname, 'dataset.json');
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as EvalDataset;

  const tag = Date.now();
  let userId: string | undefined;
  let workspaceId: string | undefined;

  try {
    const reg = await registerUser({
      name: 'EvalRunner',
      email: `eval-${tag}@zentra.local`,
      password: 'EvalPassword123!',
      workspaceName: `Eval Workspace ${tag}`,
    });
    userId = reg.user.id;
    workspaceId = reg.workspaces[0].id;

    console.log('[eval] Indexing evaluation PDFs...');
    for (const doc of dataset.documents) {
      const pdfBuffer = buildTextPdf(doc.text);
      await uploadWorkspaceDocument({
        workspaceId,
        userId,
        file: {
          originalname: doc.filename,
          buffer: pdfBuffer,
          size: pdfBuffer.length,
          mimetype: 'application/pdf',
        } as Express.Multer.File,
      });
    }

    let passedCount = 0;
    let retrievalHits = 0;
    let retrievalTotal = 0;
    let totalTokens = 0;
    let totalLatencyMs = 0;

    console.log('\n=== Zentra RAG Evaluation Results ===\n');

    for (const testCase of dataset.cases) {
      const started = Date.now();
      const result = await askWorkspaceQuestion({
        workspaceId,
        userId,
        question: testCase.question,
      });
      const latencyMs = Date.now() - started;
      totalLatencyMs += latencyMs;
      totalTokens += result.usage.totalTokens;

      const answer = result.assistantMessage.content;
      const lowerAnswer = answer.toLowerCase();

      const hasExpectedFact =
        testCase.mustContainAny.length === 0 ||
        testCase.mustContainAny.some((kw) =>
          lowerAnswer.includes(kw.toLowerCase()),
        );
      const hasForbidden = testCase.mustNotContain.some((kw) =>
        lowerAnswer.includes(kw.toLowerCase()),
      );
      const hasInlineTagLeak = /\[(?:Source\s*)?\d+\]/i.test(answer);
      const citationCountOk = testCase.expectCitations
        ? result.citations.length > 0
        : result.citations.length === 0;

      let retrievalOk = true;
      if (testCase.expectedFilename) {
        retrievalTotal += 1;
        retrievalOk = result.citations.some(
          (c) => c.filename === testCase.expectedFilename,
        );
        if (retrievalOk) retrievalHits += 1;
      }

      const passed =
        hasExpectedFact &&
        !hasForbidden &&
        !hasInlineTagLeak &&
        citationCountOk &&
        retrievalOk;

      if (passed) passedCount += 1;

      console.log(
        `[${passed ? 'PASS' : 'FAIL'}] ${testCase.id} (${testCase.category}) - ${latencyMs}ms - ${result.usage.totalTokens} tokens`,
      );
      if (!passed) {
        console.log(`  Answer: ${answer}`);
        console.log(
          `  Checks -> fact:${hasExpectedFact} noForbidden:${!hasForbidden} cleanText:${!hasInlineTagLeak} citationsOk:${citationCountOk} retrievalOk:${retrievalOk}`,
        );
      }
    }

    const totalCases = dataset.cases.length;
    const passRate = ((passedCount / totalCases) * 100).toFixed(1);
    const recallRate =
      retrievalTotal > 0
        ? ((retrievalHits / retrievalTotal) * 100).toFixed(1)
        : '100.0';
    const avgLatency = Math.round(totalLatencyMs / totalCases);

    console.log('\n=== Summary Scorecard ===');
    console.log(`Overall Pass Rate : ${passedCount}/${totalCases} (${passRate}%)`);
    console.log(`Retrieval Recall  : ${retrievalHits}/${retrievalTotal} (${recallRate}%)`);
    console.log(`Avg Latency       : ${avgLatency} ms`);
    console.log(`Total LLM Tokens  : ${totalTokens}`);

    if (passedCount !== totalCases) {
      process.exitCode = 1;
    }
  } finally {
    if (workspaceId) {
      await pool
        .query('DELETE FROM workspaces WHERE id = $1', [workspaceId])
        .catch(() => undefined);
    }
    if (userId) {
      await pool
        .query('DELETE FROM users WHERE id = $1', [userId])
        .catch(() => undefined);
    }
    await closePool();
  }
}

main().catch((err) => {
  console.error('[eval] Fatal error:', err);
  process.exitCode = 1;
});
