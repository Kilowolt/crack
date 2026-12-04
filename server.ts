import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { analyzeStructureImage, detectHandsInImage } from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB decoded limit

const AnalyzeRequestSchema = z.object({
  imageBase64: z.string().min(32).max(14_500_000),
  mimeType: z.enum(['image/jpeg', 'image/jpg', 'image/png']),
  structureHint: z.string().trim().max(120).optional(),
  userNotes: z.string().trim().max(500).optional(),
});

function matchesImageMagicBytes(buffer: Buffer, mimeType: 'image/jpeg' | 'image/png'): boolean {
  if (buffer.length < 8) {
    return false;
  }
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  return (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

const HandDetectRequestSchema = z.object({
  imageBase64: z.string().min(32).max(5_000_000),
  mimeType: z.enum(['image/jpeg', 'image/jpg', 'image/png']),
});

// Simple per-IP in-memory rate limiters
const rateLimitWindowMs = 5 * 60 * 1000;
const rateLimitMax = 25;
const handRateLimitMax = 120;
const ipRequests = new Map<string, number[]>();
const ipHandRequests = new Map<string, number[]>();

function checkRateLimit(ip: string, store = ipRequests, maxCount = rateLimitMax): boolean {
  const now = Date.now();
  const timestamps = (store.get(ip) ?? []).filter((t) => now - t < rateLimitWindowMs);
  if (timestamps.length >= maxCount) {
    store.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  store.set(ip, timestamps);
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '25mb' }));
  app.use('/mediapipe/hands', express.static(path.resolve(__dirname, 'public/mediapipe/hands')));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'structural-ai-inspector' });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      if (!checkRateLimit(clientIp)) {
        res.status(429).json({
          error: 'Too many analysis requests in a short period. Please wait a moment and try again.',
        });
        return;
      }

      const parsed = AnalyzeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid image analysis request. Please upload a valid JPG or PNG photograph.',
        });
        return;
      }

      const normalizedMime: 'image/jpeg' | 'image/png' =
        parsed.data.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';

      // Strip data URL prefix if accidentally included
      const cleanedBase64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

      const decodedBuffer = Buffer.from(cleanedBase64, 'base64');
      if (decodedBuffer.length === 0 || decodedBuffer.length > MAX_IMAGE_BYTES) {
        res.status(413).json({
          error: 'Image file size must be under 10 MB.',
        });
        return;
      }

      if (!matchesImageMagicBytes(decodedBuffer, normalizedMime)) {
        res.status(400).json({
          error: 'Uploaded file signature does not match a valid JPG or PNG image.',
        });
        return;
      }

      const analysis = await analyzeStructureImage({
        imageBase64: cleanedBase64,
        mimeType: normalizedMime,
        structureHint: parsed.data.structureHint || undefined,
        userNotes: parsed.data.userNotes || undefined,
      });

      res.status(200).json({ analysis });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected analysis error.';
      console.error('[POST /api/analyze] Error:', message);

      if (message.includes('API_KEY') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
        res.status(500).json({
          error:
            'Gemini API authentication failed on the server. Please verify your GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error:
            'Gemini API quota limit reached. Please try again shortly or review your API quota in Settings > Secrets.',
        });
        return;
      }
      if (message.includes('NOT_FOUND') || message.includes('404')) {
        res.status(500).json({
          error: 'The configured Gemini vision model could not be reached. Please try again.',
        });
        return;
      }
      if (message.includes('UNAVAILABLE') || message.includes('503')) {
        res.status(429).json({
          error:
            'The Gemini vision service is experiencing temporary high demand. Please tap Retry Analysis in a few seconds.',
        });
        return;
      }

      res.status(500).json({
        error: `AI image analysis could not be completed: ${message}`,
      });
    }
  });

  app.post('/api/detect-hands', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      if (!checkRateLimit(clientIp, ipHandRequests, handRateLimitMax)) {
        res.status(429).json({
          error: 'Hand detection rate limit reached. Pause briefly and try again.',
        });
        return;
      }

      const parsed = HandDetectRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid camera frame payload for hand detection.',
        });
        return;
      }

      const normalizedMime: 'image/jpeg' | 'image/png' =
        parsed.data.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';

      const cleanedBase64 = parsed.data.imageBase64.replace(
        /^data:image\/[a-zA-Z0-9+.-]+;base64,/,
        ''
      );
      const decodedBuffer = Buffer.from(cleanedBase64, 'base64');
      if (decodedBuffer.length === 0 || decodedBuffer.length > 4 * 1024 * 1024) {
        res.status(413).json({
          error: 'Hand test frame payload is too large.',
        });
        return;
      }

      if (!matchesImageMagicBytes(decodedBuffer, normalizedMime)) {
        res.status(400).json({
          error: 'Frame signature does not match a valid JPG or PNG image.',
        });
        return;
      }

      const result = await detectHandsInImage({
        imageBase64: cleanedBase64,
        mimeType: normalizedMime,
      });

      res.status(200).json({ result });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Hand detection error.';
      console.error('[POST /api/detect-hands] Error:', message);

      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Gemini API quota limit reached. Please pause live tracking briefly.',
        });
        return;
      }
      if (message.includes('UNAVAILABLE') || message.includes('503')) {
        res.status(429).json({
          error: 'Gemini vision service is temporarily busy. Retrying on next scan.',
        });
        return;
      }

      res.status(500).json({
        error: `Hand detection failed: ${message}`,
      });
    }
  });

  // Guarantee unmatched /api/* routes return JSON instead of falling through to index.html (<!doctype html>)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Guarantee Express middleware errors (e.g. PayloadTooLargeError or invalid JSON) return JSON instead of HTML
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!req.path.startsWith('/api')) {
        next(err);
        return;
      }
      const errObj = err as { type?: string; status?: number; message?: string } | null;
      if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
        res.status(413).json({
          error: 'Image payload is too large. Please capture or upload a smaller JPG/PNG photo.',
        });
        return;
      }
      if (errObj?.type === 'entity.parse.failed' || errObj?.status === 400) {
        res.status(400).json({
          error: 'Invalid JSON request payload.',
        });
        return;
      }
      console.error('[API Middleware Error]:', err);
      res.status(500).json({
        error: 'An unexpected server error occurred while processing the inspection request.',
      });
    }
  );

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Structural AI Inspector server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
