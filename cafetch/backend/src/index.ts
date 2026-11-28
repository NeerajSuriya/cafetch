import { buildApp } from './app';
import { config } from './config';
import { closeDatabasePool } from './database';

const app = buildApp();

async function stop(signal: NodeJS.Signals) {
  app.log.info({ signal }, 'Shutting down');
  await app.close();
  await closeDatabasePool();
}

process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));

async function start() {
  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    app.log.error(error, 'Unable to start server');
    process.exitCode = 1;
  }
}

void start();
