import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import type { RabbitMqConfig } from '../../src/core/config/config.ts';

type TestUser = 'api' | 'worker' | 'tests';

declare module 'vitest' {
  interface ProvidedContext {
    rabbitMq: Record<TestUser, RabbitMqConfig>;
  }
}

interface Definitions {
  readonly users: object[];
  readonly permissions: object[];
}

const FOLDER = new URL('../../../infrastructure/rabbitmq/', import.meta.url);

/** base64(sal + sha256(sal + contraseña)), igual que en infrastructure/tools/generate-secrets.sh. */
function hashOf(password: string): string {
  const salt = randomBytes(4);
  const digest = createHash('sha256').update(salt).update(password).digest();
  return Buffer.concat([salt, digest]).toString('base64');
}

/** Las colas, políticas y permisos del sistema real, y un usuario más que puede armar colas para una prueba. */
async function createDefinitions(passwords: Record<TestUser, string>): Promise<string> {
  const template = await readFile(new URL('definitions.template.json', FOLDER), 'utf8');
  const withHashes = template
    .replace('${API_HASH}', hashOf(passwords.api))
    .replace('${WORKER_HASH}', hashOf(passwords.worker))
    // Ninguna prueba de la API usa esta cuenta: queda con una clave que nadie conoce.
    .replace('${OPERATOR_HASH}', hashOf(randomBytes(16).toString('hex')));
  const definitions = JSON.parse(withHashes) as Definitions;
  definitions.users.push({
    name: 'tests',
    password_hash: hashOf(passwords.tests),
    hashing_algorithm: 'rabbit_password_hashing_sha256',
    tags: [],
  });
  definitions.permissions.push({ user: 'tests', vhost: 'taskflow', configure: '.*', write: '.*', read: '.*' });
  return JSON.stringify(definitions);
}

/** La misma imagen que el sistema real, con otras contraseñas. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const [api, worker, tests] = [randomBytes(16), randomBytes(16), randomBytes(16)].map((bytes) =>
    bytes.toString('hex'),
  );
  const passwords = { api: api ?? '', worker: worker ?? '', tests: tests ?? '' };

  // El Dockerfile usa COPY --chmod, que el constructor antiguo de Docker no conoce.
  const image = await GenericContainer.fromDockerfile(fileURLToPath(FOLDER))
    .withBuildkit()
    .build('taskflow-rabbitmq-test', {
      deleteOnExit: false,
    });
  const container = await image
    .withEnvironment({ RABBITMQ_NODENAME: 'rabbit@localhost', RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS: '+S 2:2' })
    .withTmpFs({ '/var/lib/rabbitmq': 'rw,mode=1777' })
    .withCopyContentToContainer([
      { content: await createDefinitions(passwords), target: '/run/secrets/definitions.json', mode: 0o444 },
    ])
    .withExposedPorts(5672)
    // RabbitMQ abre este puerto cuando ya cargó los usuarios y las colas.
    .withWaitStrategy(Wait.forListeningPorts())
    .start();

  const connection = { host: container.getHost(), port: container.getMappedPort(5672), vhost: 'taskflow' };
  project.provide('rabbitMq', {
    api: { ...connection, user: 'taskflow_api', password: passwords.api },
    worker: { ...connection, user: 'taskflow_worker', password: passwords.worker },
    tests: { ...connection, user: 'tests', password: passwords.tests },
  });
  return async () => {
    await container.stop();
  };
}
