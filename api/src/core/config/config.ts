import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const environmentSchema = z.object({
  TASKFLOW_PUBLIC_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:8080'),
  TASKFLOW_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  TASKFLOW_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).default(600),
  TASKFLOW_TASKS_PER_PERSON: z.coerce.number().int().min(1).default(20_000),
  TASKFLOW_REPORTS_PER_HOUR: z.coerce.number().int().min(1).default(30),
  HTTP_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_HOST: z.string().min(1).default('postgres'),
  DATABASE_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  DATABASE_NAME: z.string().min(1).default('taskflow_api'),
  DATABASE_USER: z.string().min(1).default('taskflow_api'),
  RABBITMQ_HOST: z.string().min(1).default('rabbitmq'),
  RABBITMQ_PORT: z.coerce.number().int().min(1).max(65_535).default(5672),
  RABBITMQ_VHOST: z.string().min(1).default('taskflow'),
  RABBITMQ_USER: z.string().min(1).default('taskflow_api'),
  REPORTS_DIRECTORY: z.string().min(1).default('/reports'),
  SECRETS_DIRECTORY: z.string().min(1).default('/run/secrets'),
});

export interface DatabaseConfig {
  readonly host: string;
  readonly port: number;
  readonly name: string;
  readonly user: string;
  readonly password: string;
}

export interface RabbitMqConfig {
  readonly host: string;
  readonly port: number;
  readonly vhost: string;
  readonly user: string;
  readonly password: string;
}

export interface Config {
  /** La dirección con la que se abre TaskFlow. Con `https`, la cookie de la sesión exige una conexión segura. */
  readonly publicOrigin: string;
  readonly logLevel: 'debug' | 'info' | 'warn' | 'error';
  /** Lo que una persona puede pedir. Lo cuenta cada copia de la API por su lado. */
  readonly requestsPerMinute: number;
  /** Las tareas que una persona puede tener. */
  readonly tasksPerPerson: number;
  /** Los reportes que una persona puede pedir. Se cuentan en la base, así que vale para todas las copias. */
  readonly reportsPerHour: number;
  /** Donde el worker deja los archivos. La API solo los lee. */
  readonly reportsDirectory: string;
  readonly httpPort: number;
  readonly database: DatabaseConfig;
  readonly rabbitMq: RabbitMqConfig;
  /** De esta clave salen las que firman los tokens y ocultan los intentos de ingreso. */
  readonly masterKey: Uint8Array;
}

const SECRET_MIN_LENGTH = 32;

function readSecret(directory: string, name: string): string {
  const secret = readFileSync(join(directory, name), 'utf8').trim();
  if (secret.length < SECRET_MIN_LENGTH) throw new Error(`The secret ${name} is too short`);
  return secret;
}

/** Se llama una vez, al arrancar. Si algo falta o no es válido, la API no arranca. */
export function loadConfig(environment: NodeJS.ProcessEnv): Config {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);

  const values = parsed.data;
  return {
    publicOrigin: new URL(values.TASKFLOW_PUBLIC_URL).origin,
    logLevel: values.TASKFLOW_LOG_LEVEL,
    requestsPerMinute: values.TASKFLOW_REQUESTS_PER_MINUTE,
    tasksPerPerson: values.TASKFLOW_TASKS_PER_PERSON,
    reportsPerHour: values.TASKFLOW_REPORTS_PER_HOUR,
    reportsDirectory: values.REPORTS_DIRECTORY,
    httpPort: values.HTTP_PORT,
    database: {
      host: values.DATABASE_HOST,
      port: values.DATABASE_PORT,
      name: values.DATABASE_NAME,
      user: values.DATABASE_USER,
      password: readSecret(values.SECRETS_DIRECTORY, 'postgres_password'),
    },
    rabbitMq: {
      host: values.RABBITMQ_HOST,
      port: values.RABBITMQ_PORT,
      vhost: values.RABBITMQ_VHOST,
      user: values.RABBITMQ_USER,
      password: readSecret(values.SECRETS_DIRECTORY, 'rabbitmq_password'),
    },
    masterKey: Buffer.from(readSecret(values.SECRETS_DIRECTORY, 'jwt_signing_key')),
  };
}
