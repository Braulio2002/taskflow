import type { Clock } from '../../shared/application/clock.ts';
import type { Database } from '../database/database.ts';
import { failureReason } from '../logging/failure-reason.ts';
import type { Logger } from '../logging/logger.ts';
import type {
  OpenPublisherChannel,
  OutgoingMessage,
  PublisherChannel,
  PublishOutcome,
} from '../messaging/rabbitmq-publisher.ts';
import { Backoff, pause } from '../time/backoff.ts';
import { OutboxQueue, type PendingEvent } from './outbox-queue.ts';

// Preguntar cinco veces por segundo cuesta poco: el índice solo tiene lo que falta publicar.
const POLL_MS = 200;
const STANDBY_MS = 2000;
const UNROUTABLE_RETRY_MS = 5000;

interface Dependencies {
  readonly database: Database;
  readonly openChannel: OpenPublisherChannel;
  readonly clock: Clock;
  readonly logger: Logger;
}

/** La forma que promete `contracts/events`. */
function toMessage(event: PendingEvent): OutgoingMessage {
  const { id, type, ownerId, sequence, correlationId, causationId, occurredAt, data } = event;
  const body = { id, type, schema: 1, occurredAt, ownerId, sequence, correlationId, causationId, data };
  return { id, type, correlationId, body: JSON.stringify(body) };
}

/**
 * Lleva a RabbitMQ los eventos que esperan en la base, por tandas y en orden (ADR 0002).
 * Corre dentro de cada copia de la API, pero publica solo la que tiene el turno. Si algo falla, los eventos esperan.
 */
export class OutboxPublisher {
  readonly #deps: Dependencies;
  readonly #stopping = new AbortController();
  readonly #backoff = new Backoff();
  // Personas con un evento que ninguna cola recibió, y desde cuándo reintentarlo. Las demás no tienen por qué esperar.
  readonly #retryAt = new Map<string, number>();
  #running: Promise<void> | undefined;

  constructor(dependencies: Dependencies) {
    this.#deps = dependencies;
  }

  start(): void {
    this.#running ??= this.#run();
  }

  /** Termina la tanda que tiene en la mano y deja el turno. */
  async stop(): Promise<void> {
    this.#stopping.abort();
    await this.#running;
  }

  #isStopping(): boolean {
    return this.#stopping.signal.aborted;
  }

  async #run(): Promise<void> {
    while (!this.#isStopping()) await pause(await this.#tryToPublish(), this.#stopping.signal);
  }

  /** Publica mientras pueda. Al volver, dice cuánto hay que esperar para intentarlo otra vez. */
  async #tryToPublish(): Promise<number> {
    const { database, logger } = this.#deps;
    try {
      await database.connection().execute((connection) => this.#publishInTurn(new OutboxQueue(connection)));
      return STANDBY_MS;
    } catch (error) {
      const retryInMs = this.#backoff.next();
      // Una caída larga se avisa una vez, y no con cada intento.
      const level = this.#backoff.failures === 1 ? 'warn' : 'debug';
      logger[level]({ reason: failureReason(error), retryInMs }, 'events are waiting: could not publish them');
      return retryInMs;
    }
  }

  async #publishInTurn(queue: OutboxQueue): Promise<void> {
    if (!(await queue.takeTurn())) {
      // La base contestó y publica otra copia: lo que haya fallado antes aquí ya pasó.
      this.#backoff.reset();
      return;
    }
    try {
      const channel = await this.#deps.openChannel();
      try {
        await this.#publishUntilStopped(queue, channel);
      } finally {
        await channel.close();
      }
    } finally {
      await queue.leaveTurn();
    }
  }

  async #publishUntilStopped(queue: OutboxQueue, channel: PublisherChannel): Promise<void> {
    while (!this.#isStopping()) {
      this.#releaseOwners();
      const events = await queue.next([...this.#retryAt.keys()]);
      if (events.length > 0) {
        await this.#publish(events, queue, channel);
        continue;
      }
      this.#noteRecovery();
      await pause(POLL_MS, this.#stopping.signal);
    }
  }

  #releaseOwners(): void {
    const now = performance.now();
    for (const [ownerId, retryAt] of this.#retryAt) if (retryAt <= now) this.#retryAt.delete(ownerId);
  }

  /**
   * Envía toda la tanda sin esperar la confirmación de cada evento. El canal conserva el orden, y RabbitMQ y PostgreSQL
   * escriben en el disco una vez por tanda. Si falla uno del medio, los siguientes pudieron llegar antes que él: el
   * worker ve el salto en la numeración y, cuando haga falta un reporte, pide la copia completa (ADR 0003).
   */
  async #publish(events: readonly PendingEvent[], queue: OutboxQueue, channel: PublisherChannel): Promise<void> {
    const sending = events.map((event) => channel.publish(toMessage(event)));
    const results = await Promise.allSettled(sending);
    const eventsThatWere = (outcome: PublishOutcome): PendingEvent[] =>
      events.filter((_, index) => {
        const result = results[index];
        return result?.status === 'fulfilled' && result.value === outcome;
      });

    const accepted = eventsThatWere('accepted');
    if (accepted.length > 0) {
      await queue.markAsPublished(accepted, this.#deps.clock.now());
      this.#noteRecovery();
    }
    for (const event of eventsThatWere('unroutable')) this.#holdBack(event);
    // Si alguno falló, aquí sale su error: se cierra la conexión y se vuelve a empezar con los que quedaron.
    await Promise.all(sending);
  }

  #holdBack({ id: eventId, type, ownerId, correlationId }: PendingEvent): void {
    // Los demás eventos de la misma persona vienen en la misma tanda: con un aviso alcanza.
    if (this.#retryAt.has(ownerId)) return;
    this.#retryAt.set(ownerId, performance.now() + UNROUTABLE_RETRY_MS);
    this.#deps.logger.error(
      { eventId, type, correlationId },
      'no queue receives this event: check the RabbitMQ bindings',
    );
  }

  /** Solo después de un avance de verdad: con la cola llena, RabbitMQ deja entrar y rechaza cada evento. */
  #noteRecovery(): void {
    if (this.#backoff.failures > 0) this.#deps.logger.info('publishing events again');
    this.#backoff.reset();
  }
}
