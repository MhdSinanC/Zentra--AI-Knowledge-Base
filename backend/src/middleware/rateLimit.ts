import rateLimit from 'express-rate-limit';

function createLimiter(options: {
  windowMs: number;
  limit: number;
  message: string;
}) {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: options.message,
        },
      });
    },
  });
}

export const apiLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  message: 'Too many requests from this IP. Please try again later.',
});

export const authLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many authentication attempts. Please wait 15 minutes and try again.',
});

export const aiLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 25,
  message: 'Too many AI or upload requests. Please slow down and try again shortly.',
});
