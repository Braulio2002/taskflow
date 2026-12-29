import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import type { DatabaseConfig } from '../../src/core/config/config.ts';

declare module 'vitest' {
  interface ProvidedContext {
    database: DatabaseConfig;
  }
}

const REPOSITORY = new URL('../../../', import.meta.url);
const MIGRATIONS = new URL('database/api/migrations/', REPOSITORY);

const passwords = {
  postgres_migrations: randomBytes(16).toString('hex'),
  postgres_api: randomBytes(16).toString('hex'),
  postgres_worker: randomBytes(16).toString('hex'),
};

/** La misma imagen, los mismos roles y las mismas migraciones que el sistema real: así se prueban también los permisos. */
async function startPostgres(): Promise<StartedTestContainer> {
  const context = fileURLToPath(new URL('infrastructure/postgres/', REPOSITORY));
  const image = await GenericContainer.fromDockerfile(context).build('taskflow-postgres-test', { deleteOnExit: false });
  const container = await image
    .withEnvironment({ POSTGRES_PASSWORD: randomBytes(16).toString('hex') })
    .withCommand(['postgres', '-c', 'shared_preload_libraries=pg_stat_statements', '-c', 'fsync=off'])
    .withTmpFs({ '/var/lib/postgresql': 'rw' })
    .withCopyContentToContainer(
      Object.entries(passwords).map(([name, content]) => ({ content, target: `/run/secrets/${name}` })),
    )
    .withCopyFilesToContainer([
      // Con sus propios permisos: si el clon los tiene cerrados, el usuario de PostgreSQL no podría leerlo.
      {
        source: fileURLToPath(new URL('infrastructure/postgres/roles.sql', REPOSITORY)),
        target: '/run/roles.sql',
        mode: 0o444,
      },
    ])
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .start();

  const { exitCode, output } = await container.exec(['psql', '-U', 'postgres', '-q', '-f', '/run/roles.sql']);
  if (exitCode !== 0) throw new Error(`Could not create the roles: ${output}`);
  return container;
}

async function migrate(host: string, port: number): Promise<void> {
  const client = new Client({
    host,
    port,
    database: 'taskflow_api',
    user: 'taskflow_migrations',
    password: passwords.postgres_migrations,
  });
  await client.connect();
  for (const file of (await readdir(MIGRATIONS)).sort((a, b) => a.localeCompare(b))) {
    const [up = ''] = (await readFile(new URL(file, MIGRATIONS), 'utf8')).split('-- migrate:down');
    await client.query(up);
  }
  await client.end();
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await startPostgres();
  const host = container.getHost();
  const port = container.getMappedPort(5432);
  await migrate(host, port);
  project.provide('database', {
    host,
    port,
    name: 'taskflow_api',
    user: 'taskflow_api',
    password: passwords.postgres_api,
  });
  return async () => {
    await container.stop();
  };
}
