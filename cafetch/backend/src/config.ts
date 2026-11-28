import { isIP } from 'node:net';

const nodeEnvironments = ['development', 'test', 'production'] as const;

type NodeEnvironment = (typeof nodeEnvironments)[number];

function getNodeEnvironment(): NodeEnvironment {
  const value = process.env.NODE_ENV ?? 'development';

  if (!nodeEnvironments.includes(value as NodeEnvironment)) {
    throw new Error('NODE_ENV must be development, test, or production.');
  }

  return value as NodeEnvironment;
}

function getPort(): number {
  const value = process.env.PORT ?? '8080';

  if (!/^\d+$/.test(value)) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const port = Number(value);

  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  return port;
}

function isValidHostname(value: string): boolean {
  const hostname = value.endsWith('.') ? value.slice(0, -1) : value;

  if (hostname.length === 0 || hostname.length > 253) {
    return false;
  }

  return hostname.split('.').every((label) =>
    /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label)
  );
}

function resemblesIpv4Address(value: string): boolean {
  return value.includes('.') && value.split('.').every((part) => /^\d+$/.test(part));
}

function getHost(): string {
  const value = process.env.HOST ?? '0.0.0.0';

  if (/\s/.test(value) || value === '') {
    throw new Error('HOST must be a valid IPv4 address, IPv6 address, or hostname.');
  }

  if (isIP(value) !== 0 || (!resemblesIpv4Address(value) && isValidHostname(value))) {
    return value;
  }

  throw new Error('HOST must be a valid IPv4 address, IPv6 address, or hostname.');
}

function getDatabaseUrl(): string | undefined {
  const value = process.env.DATABASE_URL;

  if (value === undefined) {
    return undefined;
  }

  if (value === '' || /\s/.test(value)) {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection string.');
  }

  try {
    const url = new URL(value);

    if ((url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') || url.hostname === '') {
      throw new Error();
    }
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection string.');
  }

  return value;
}

export const config = Object.freeze({
  nodeEnvironment: getNodeEnvironment(),
  host: getHost(),
  port: getPort(),
  databaseUrl: getDatabaseUrl(),
});

export function requireDatabaseUrl(): string {
  if (config.databaseUrl === undefined) {
    throw new Error('DATABASE_URL is required for database operations.');
  }

  return config.databaseUrl;
}
