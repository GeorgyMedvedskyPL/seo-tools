import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { ChainResult } from './redirect-chain/index.ts';

export type AppOptions = {
  checkChain: (url: string) => Promise<ChainResult>;
  maxConcurrentChecks: number;
  checksPerMinute: number;
  logger: boolean;
};

const checkBodySchema = {
  type: 'object',
  required: ['url'],
  properties: {
    url: { type: 'string', minLength: 1, maxLength: 2048 },
  },
} as const;

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger,
    bodyLimit: 4096,
    ajv: { customOptions: { coerceTypes: false } },
  });
  await app.register(rateLimit, { global: false });

  let activeChecks = 0;

  app.get('/api/health', () => ({ status: 'ok' }));

  app.post<{ Body: { url: string } }>(
    '/api/check',
    {
      schema: { body: checkBodySchema },
      config: {
        rateLimit: {
          max: options.checksPerMinute,
          timeWindow: '1 minute',
          keyGenerator: () => 'all-clients',
        },
      },
    },
    async (request, reply) => {
      if (activeChecks >= options.maxConcurrentChecks) {
        return reply.code(503).send({ error: 'busy' });
      }
      activeChecks += 1;
      try {
        return await options.checkChain(request.body.url.trim());
      } finally {
        activeChecks -= 1;
      }
    },
  );

  return app;
}
