import { format } from 'prettier';
import { createApp } from '../src/app.ts';
import { createDatabase } from '../src/core/database/database.ts';
import { createLogger } from '../src/core/logging/logger.ts';

export const CONTRACT_FILE = new URL('../../contracts/openapi.json', import.meta.url);

/** El contrato según las rutas que existen ahora. No se conecta a la base: solo hace falta al atender una petición. */
export async function createContract(): Promise<string> {
  const logger = createLogger('error');
  const database = createDatabase({ host: 'unused', port: 1, name: 'unused', user: 'unused', password: '' }, logger);
  const server = await createApp({ database, logger });
  await server.ready();
  const contract = JSON.stringify(server.swagger());
  await server.close();
  return format(contract, { parser: 'json', printWidth: 120 });
}
