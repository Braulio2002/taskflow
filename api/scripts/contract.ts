import { format } from 'prettier';
import { createApp } from '../src/app.ts';
import { createDatabase } from '../src/core/database/database.ts';
import { createLogger } from '../src/core/logging/logger.ts';
import { systemClock } from '../src/core/time/system-clock.ts';

export const CONTRACT_FILE = new URL('../../contracts/openapi.json', import.meta.url);

/** El contrato según las rutas que existen ahora. No se conecta a la base: solo hace falta al atender una petición. */
export async function createContract(): Promise<string> {
  const logger = createLogger('error');
  const database = createDatabase({ host: 'unused', port: 1, name: 'unused', user: 'unused', password: '' }, logger);
  const config = {
    publicOrigin: 'http://localhost:8080',
    masterKey: new Uint8Array(32),
    requestsPerMinute: 1,
    tasksPerPerson: 1,
    reportsPerHour: 1,
    reportsDirectory: 'unused',
    rabbitMq: { host: 'unused', port: 1, vhost: 'unused', user: 'unused', password: '' },
  };
  const server = await createApp({ config, database, logger, clock: systemClock });
  await server.ready();
  const contract = JSON.stringify(server.swagger());
  await server.close();
  return format(contract, { parser: 'json', printWidth: 120 });
}
