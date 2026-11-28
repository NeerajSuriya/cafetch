import Fastify from 'fastify';

import { checkDatabaseConnection } from './database';

export function buildApp() {
  const app = Fastify({ logger: true });

  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/health/database', async (_request, reply) => {
    try {
      await checkDatabaseConnection();
      return { status: 'ok' };
    } catch {
      app.log.error('Database health check failed');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  return app;
}
