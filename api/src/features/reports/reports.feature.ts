import type { FastifyInstance } from 'fastify';
import { isDatabaseUnavailable } from '../../core/database/database-errors.ts';
import { pingDatabase, type Database } from '../../core/database/database.ts';
import type { Logger } from '../../core/logging/logger.ts';
import type { MessageHandler } from '../../core/messaging/rabbitmq-consumer.ts';
import type { Clock } from '../../shared/application/clock.ts';
import type { IdGenerator } from '../../shared/application/id-generator.ts';
import { GetReport } from './application/get-report.use-case.ts';
import { ListReports } from './application/list-reports.use-case.ts';
import { OpenReportFile } from './application/open-report-file.use-case.ts';
import { RecordReportAnswer } from './application/record-report-answer.use-case.ts';
import { RequestReport } from './application/request-report.use-case.ts';
import { SendSnapshot } from './application/send-snapshot.use-case.ts';
import { DiskReportFiles } from './infrastructure/disk-report-files.ts';
import { KyselyReportReader } from './infrastructure/kysely-report.reader.ts';
import { KyselyReportsUnitOfWork } from './infrastructure/kysely-reports-unit-of-work.ts';
import { reportsRoutes } from './presentation/reports.routes.ts';
import { WorkerMessagesHandler } from './presentation/worker-messages.handler.ts';

interface SharedOptions {
  readonly database: Database;
  readonly clock: Clock;
  readonly ids: IdGenerator;
}

export interface ReportsFeatureOptions extends SharedOptions {
  readonly reportsPerHour: number;
  /** La carpeta que comparte con el worker. */
  readonly reportsDirectory: string;
}

/** Conecta las rutas de la feature. Se registran dentro de la zona privada, que ya sabe quién es la persona. */
export async function registerReports(privateArea: FastifyInstance, options: ReportsFeatureOptions): Promise<void> {
  const { database, clock, ids, reportsPerHour, reportsDirectory } = options;
  const unitOfWork = new KyselyReportsUnitOfWork(database, ids);
  const reader = new KyselyReportReader(database);

  await privateArea.register(reportsRoutes, {
    prefix: '/api/v1',
    requestReport: new RequestReport({ unitOfWork, clock, ids, reportsPerHour }),
    listReports: new ListReports({ reader, clock }),
    getReport: new GetReport({ reader, clock }),
    openReportFile: new OpenReportFile({ reader, files: new DiskReportFiles(reportsDirectory) }),
  });
}

/** Conecta la otra entrada de la feature: lo que contesta el worker. */
export function createWorkerMessagesHandler(options: SharedOptions & { readonly logger: Logger }): MessageHandler {
  const { database, clock, ids, logger } = options;
  const unitOfWork = new KyselyReportsUnitOfWork(database, ids);
  const handler = new WorkerMessagesHandler({
    recordReportAnswer: new RecordReportAnswer({ unitOfWork, clock }),
    sendSnapshot: new SendSnapshot({ unitOfWork, clock }),
    logger,
  });
  return {
    handle: (body) => handler.handle(body),
    isUnavailable: isDatabaseUnavailable,
    checkAvailable: () => pingDatabase(database),
  };
}
