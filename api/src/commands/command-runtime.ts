import { loadConfig, type Config } from '../core/config/config.ts';
import { createDatabase, type Database } from '../core/database/database.ts';
import { createLogger, LoggedSecurityEvents } from '../core/logging/logger.ts';
import type { SecurityLog } from '../shared/application/security-log.ts';

interface CommandContext {
  readonly config: Config;
  readonly database: Database;
  readonly securityLog: SecurityLog;
  /** Lo que lee la persona. Los registros van aparte, por la salida de errores. */
  readonly say: (text: string) => void;
}

/** Lo que comparten las tareas que se ejecutan a mano: la configuración de la API, su base y cómo terminar. */
export async function runCommand(command: (context: CommandContext) => Promise<boolean>): Promise<void> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.logLevel, process.stderr);
  const database = createDatabase(config.database, logger);
  try {
    const isDone = await command({
      config,
      database,
      securityLog: new LoggedSecurityEvents(logger),
      say: (text) => process.stdout.write(`${text}\n`),
    });
    if (!isDone) process.exitCode = 1;
  } catch (error) {
    logger.error({ error }, 'the command failed');
    process.exitCode = 1;
  } finally {
    await database.destroy();
  }
}
