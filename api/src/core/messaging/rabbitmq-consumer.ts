import type { Channel, ConsumeMessage } from 'amqplib';
import type { RabbitMqConfig } from '../config/config.ts';
import { failureReason } from '../logging/failure-reason.ts';
import type { Logger } from '../logging/logger.ts';
import { Backoff, pause } from '../time/backoff.ts';
import { closeConnection, openConnection } from './rabbitmq-connection.ts';
import { RabbitMqSubscription, type Verdict } from './rabbitmq-subscription.ts';

const RETRY_MS = 1000;
/** Con mensajes esperando, el primero llega enseguida. Si en este tiempo no llegó ninguno, es que no había. */
const IDLE_MS = 2000;

/** No cumple el contrato, y repetirlo daría lo mismo. Los problemas dicen qué campo está mal, nunca su valor. */
export class MalformedMessageError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super('The message does not follow the contract');
    this.name = 'MalformedMessageError';
    this.problems = problems;
  }
}

/** Lo que se hace con cada mensaje. */
export interface MessageHandler {
  /** Falla con `MalformedMessageError` si no se entiende. */
  handle(body: string): Promise<void>;
  /** ¿Falló por algo de afuera, como la base? Entonces el mensaje está sano y no gasta un intento. */
  isUnavailable(error: unknown): boolean;
  /** Falla mientras lo de afuera no responda. */
  checkAvailable(): Promise<void>;
}

/** Lo que identifica a un mensaje en los registros, aunque no se entienda lo que trae. */
interface MessageLabels {
  readonly messageId?: string;
  readonly type?: string;
  readonly correlationId?: string;
}

interface Dependencies {
  readonly config: RabbitMqConfig;
  readonly queue: string;
  readonly handler: MessageHandler;
  readonly logger: Logger;
}

/** Recibe los mensajes de una cola, de uno en uno. Qué pasa cuando algo falla está en el ADR 0004. */
export class RabbitMqConsumer {
  readonly #deps: Dependencies;
  readonly #stopping = new AbortController();
  readonly #backoff = new Backoff();
  #running: Promise<void> | undefined;
  #idleTimer: NodeJS.Timeout | undefined;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  start(): void {
    this.#running ??= this.#run();
  }

  /** Termina el mensaje que tiene en la mano. Los demás vuelven a la cola. */
  async stop(): Promise<void> {
    this.#stopping.abort();
    await this.#running;
  }

  async #run(): Promise<void> {
    while (!this.#stopping.signal.aborted) {
      try {
        await this.#receive();
      } catch (error) {
        const retryInMs = this.#backoff.next();
        // Una caída larga se avisa una vez, y no con cada intento.
        const level = this.#backoff.failures === 1 ? 'warn' : 'debug';
        this.#deps.logger[level]({ reason: failureReason(error), retryInMs }, 'messages are waiting: cannot receive');
        await pause(retryInMs, this.#stopping.signal);
      }
    }
  }

  /** Recibe hasta que se pida parar, o hasta que algo impida seguir. */
  async #receive(): Promise<void> {
    const { config, queue, handler } = this.#deps;
    await handler.checkAvailable();
    const connection = await openConnection(config, 'consumer');
    let channel: Channel | undefined;
    try {
      channel = await connection.createChannel();
      this.#idleTimer = setTimeout(this.#noteRecovery, IDLE_MS);
      const subscription = await RabbitMqSubscription.start(channel, queue, this.#attend);
      await subscription.untilStopped(this.#stopping.signal);
    } finally {
      clearTimeout(this.#idleTimer);
      await closeConnection(connection, channel);
    }
  }

  readonly #attend = async (message: ConsumeMessage): Promise<Verdict> => {
    clearTimeout(this.#idleTimer);
    const verdict = await this.#process(message);
    if (verdict !== 'give-back') this.#noteRecovery();
    return verdict;
  };

  async #process({ content, properties }: ConsumeMessage): Promise<Verdict> {
    const { handler, logger } = this.#deps;
    const { messageId, type, correlationId } = properties as MessageLabels;
    try {
      await handler.handle(content.toString());
      return 'done';
    } catch (error) {
      if (handler.isUnavailable(error)) return 'give-back';
      const message = { messageId, type, correlationId };
      if (error instanceof MalformedMessageError) {
        logger.error({ ...message, problems: error.problems }, 'message set aside: it does not follow the contract');
        return 'set-aside';
      }
      logger.error({ ...message, error }, 'could not process a message: it goes back to the queue');
      await pause(RETRY_MS, this.#stopping.signal);
      return 'retry';
    }
  }

  /** Conectarse no alcanza: la base puede contestar la pregunta de prueba y fallar con cada mensaje. */
  readonly #noteRecovery = (): void => {
    if (this.#backoff.failures > 0) this.#deps.logger.info('receiving messages again');
    this.#backoff.reset();
  };
}
