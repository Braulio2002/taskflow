import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config/config.ts';

const SECRET = 'a'.repeat(64);

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'taskflow-config-'));
  await writeFile(join(directory, 'postgres_password'), `${SECRET}\n`);
  await writeFile(join(directory, 'rabbitmq_password'), SECRET);
  await writeFile(join(directory, 'jwt_signing_key'), SECRET);
});
afterEach(async () => {
  await rm(directory, { recursive: true });
});

describe('loadConfig', () => {
  it('FR-19 needs no variables: everything has a value that works', () => {
    const config = loadConfig({ SECRETS_DIRECTORY: directory });
    expect(config).toMatchObject({
      publicOrigin: 'http://localhost:8080',
      logLevel: 'info',
      requestsPerMinute: 600,
      tasksPerPerson: 20_000,
      reportsPerHour: 30,
      reportsDirectory: '/reports',
      httpPort: 3000,
      database: { host: 'postgres', port: 5432, name: 'taskflow_api', user: 'taskflow_api', password: SECRET },
      rabbitMq: { host: 'rabbitmq', port: 5672, vhost: 'taskflow', user: 'taskflow_api', password: SECRET },
    });
  });

  it('keeps only the origin of the public address', () => {
    const config = loadConfig({
      SECRETS_DIRECTORY: directory,
      TASKFLOW_PUBLIC_URL: 'https://Tareas.example.com:443/x',
    });
    expect(config.publicOrigin).toBe('https://tareas.example.com');
  });

  it.each([
    ['TASKFLOW_PUBLIC_URL', 'ftp://example.com'],
    ['TASKFLOW_LOG_LEVEL', 'verbose'],
    ['HTTP_PORT', '70000'],
    ['TASKFLOW_REQUESTS_PER_MINUTE', '0'],
    ['TASKFLOW_TASKS_PER_PERSON', '0'],
    ['TASKFLOW_REPORTS_PER_HOUR', 'many'],
    ['DATABASE_PORT', 'abc'],
    ['RABBITMQ_PORT', '-1'],
  ])('does not start with an invalid %s, and says which one it is', (name, value) => {
    expect(() => loadConfig({ SECRETS_DIRECTORY: directory, [name]: value })).toThrow(name);
  });

  it('does not start without a secret, or with one that is too short', async () => {
    await writeFile(join(directory, 'jwt_signing_key'), 'short');
    expect(() => loadConfig({ SECRETS_DIRECTORY: directory })).toThrow('The secret jwt_signing_key is too short');
    await rm(join(directory, 'jwt_signing_key'));
    expect(() => loadConfig({ SECRETS_DIRECTORY: directory })).toThrow('jwt_signing_key');
  });
});
