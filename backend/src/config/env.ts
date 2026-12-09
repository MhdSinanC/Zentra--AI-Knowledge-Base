import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load shared root .env file in development; in production environments,
// platform-injected process.env variables take precedence automatically.
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().min(1).default('7d'),

    LLM_PROVIDER: z.enum(['ollama', 'gemini']).default('ollama'),
    EMBEDDING_PROVIDER: z.enum(['ollama', 'gemini']).default('ollama'),

    OLLAMA_BASE_URL: z.string().url().default('http://localhost:11434'),
    OLLAMA_CHAT_MODEL: z.string().min(1).default('qwen2.5:3b'),
    OLLAMA_EMBED_MODEL: z.string().min(1).default('nomic-embed-text'),

    GEMINI_API_KEY: z.string().trim().optional(),
    GEMINI_CHAT_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
    GEMINI_EMBED_MODEL: z.string().min(1).default('gemini-embedding-001'),
    EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),
  })
  .superRefine((data, ctx) => {
    const usesGemini =
      data.LLM_PROVIDER === 'gemini' || data.EMBEDDING_PROVIDER === 'gemini';

    if (
      usesGemini &&
      (!data.GEMINI_API_KEY || data.GEMINI_API_KEY === 'your_gemini_api_key_here')
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GEMINI_API_KEY'],
        message: 'GEMINI_API_KEY is required when LLM_PROVIDER or EMBEDDING_PROVIDER is set to "gemini"',
      });
    }

    if (
      data.NODE_ENV === 'production' &&
      (data.JWT_SECRET.startsWith('dev_only_') || data.JWT_SECRET.startsWith('change_me_'))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'A production-safe JWT_SECRET must be set in production',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
