import { buildApp } from './app.ts';
import { checkRedirectChain, defaultCheckOptions } from './redirect-chain/index.ts';

const app = await buildApp({
  checkChain: (url) => checkRedirectChain(url, defaultCheckOptions),
  maxConcurrentChecks: 4,
  checksPerMinute: 60,
  logger: true,
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({
  host: process.env.HOST ?? '0.0.0.0',
  port: Number(process.env.PORT ?? 3000),
});
