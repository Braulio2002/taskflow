/** Escribe `contracts/openapi.json` a partir de las rutas. Se usa con `npm run contract`. */
import { writeFile } from 'node:fs/promises';
import { CONTRACT_FILE, createContract } from './contract.ts';

await writeFile(CONTRACT_FILE, await createContract());
