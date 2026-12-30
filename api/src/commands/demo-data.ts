import { randomBytes } from 'node:crypto';
import { systemClock } from '../core/time/system-clock.ts';
import { runCommand } from './command-runtime.ts';
import { createDemoAccount } from './demo-account.ts';
import { DEMO_TASKS } from './demo-tasks.ts';

await runCommand(async ({ config, database, securityLog, say }) => {
  const email = `marisol.${randomBytes(4).toString('hex')}@example.com`;
  const password = randomBytes(12).toString('base64url');
  const { masterKey, tasksPerPerson, publicOrigin } = config;
  const now = systemClock.now();
  // El correo sale antes de empezar: si esto se corta a la mitad, con él se borra lo que haya quedado.
  say(`Creando la cuenta ${email}`);
  await createDemoAccount({ database, securityLog, masterKey, tasksPerPerson, now, email, password });

  say(`
Cuenta de demostración creada con ${String(DEMO_TASKS.length)} tareas.

  Dirección:  ${publicOrigin}
  Correo:     ${email}
  Contraseña: ${password}

Anota la contraseña: no se vuelve a mostrar.`);
  return true;
});
