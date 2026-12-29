import { readFile } from 'node:fs/promises';
import { Ajv2020 } from 'ajv/dist/2020.js';

const CONTRACTS = new URL('../../../contracts/events/', import.meta.url);

/** Una función que dice qué tiene de malo un mensaje según el contrato. Si no tiene nada, devuelve `null`. */
export async function contractProblems(
  direction: 'api-to-worker' | 'worker-to-api',
): Promise<(message: object) => object | null> {
  const schema = JSON.parse(await readFile(new URL(`${direction}.schema.json`, CONTRACTS), 'utf8')) as object;
  const isValid = new Ajv2020({ strict: false, validateFormats: false }).compile(schema);
  return (message) => (isValid(message) ? null : (isValid.errors ?? []));
}
