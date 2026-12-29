import type { Logger } from '../../../core/logging/logger.ts';
import { requestContext } from '../../../core/logging/request-context.ts';
import { MalformedMessageError } from '../../../core/messaging/rabbitmq-consumer.ts';
import { UnauthenticatedError } from '../../../shared/domain/unauthenticated.error.ts';
import type { RecordReportAnswer } from '../application/record-report-answer.use-case.ts';
import type { SendSnapshot } from '../application/send-snapshot.use-case.ts';
import { workerMessage, type WorkerMessage } from './worker-messages.schemas.ts';

interface Dependencies {
  readonly recordReportAnswer: RecordReportAnswer;
  readonly sendSnapshot: SendSnapshot;
  readonly logger: Logger;
}

/** Atiende lo que contesta el worker, igual que una ruta atiende una petición. */
export class WorkerMessagesHandler {
  readonly #deps: Dependencies;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  async handle(body: string): Promise<void> {
    const message = parse(body);
    const { id: causationId, correlationId } = message;
    await requestContext.run({ correlationId, causationId }, async () => this.#attend(message));
  }

  async #attend(message: WorkerMessage): Promise<void> {
    const { logger } = this.#deps;
    const { reportId } = message.data;
    try {
      const isUseful = await this.#execute(message);
      logger.info({ type: message.type, reportId, isUseful }, 'worker answer received');
    } catch (error) {
      if (!(error instanceof UnauthenticatedError)) throw error;
      // La cuenta se eliminó mientras el reporte estaba en camino: ya no hay a quién entregarlo.
      logger.info({ type: message.type, reportId }, 'worker answer ignored: the account no longer exists');
    }
  }

  #execute(message: WorkerMessage): Promise<boolean> {
    const { recordReportAnswer, sendSnapshot } = this.#deps;
    const { ownerId } = message;
    switch (message.type) {
      case 'snapshot.requested':
        return sendSnapshot.execute({ ownerId, ...message.data });
      case 'report.failed': {
        const { reportId, requestSequence, code } = message.data;
        return recordReportAnswer.execute({ ownerId, reportId, requestSequence, outcome: { type: 'failed', code } });
      }
      case 'report.generated': {
        const { reportId, requestSequence, calculatedAt, ...result } = message.data;
        const outcome = { type: 'generated', calculatedAt, result } as const;
        return recordReportAnswer.execute({ ownerId, reportId, requestSequence, outcome });
      }
    }
  }
}

function parse(body: string): WorkerMessage {
  const { data, error } = workerMessage.safeParse(parseJson(body));
  if (error === undefined) return data;
  throw new MalformedMessageError(error.issues.map(({ path, code }) => `${path.join('.')}: ${code}`));
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new MalformedMessageError(['it is not JSON']);
  }
}
