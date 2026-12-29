import type { Clock } from '../../shared/application/clock.ts';
import type { Database } from '../database/database.ts';
import { failureReason } from '../logging/failure-reason.ts';
import type { Logger } from '../logging/logger.ts';
import type { OpenPublisherChannel, OutgoingMessage, PublisherChannel } from '../messaging/rabbitmq-publisher.ts';
import { Backoff, pause } from '../time/backoff.ts';
import { OutboxQueue, type PendingEvent } from './outbox-queue.ts';

// Preguntar dos veces por segundo cuesta poco: el índice solo tiene lo que falta publicar.
const POLL_MS = 500;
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
 * Lleva a RabbitMQ los eventos que esperan en la base, de uno en uno y en orden (ADR 0002).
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

  /** Termina el evento que tiene en la mano y deja el turno. */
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
      for (const event of events) {
        if (this.#isStopping()) return;
        if (!this.#retryAt.has(event.ownerId)) await this.#publish(event, queue, channel);
      }
      if (events.length > 0) continue;
      this.#noteRecovery();
      await pause(POLL_MS, this.#stopping.signal);
    }
  }

  #releaseOwners(): void {
    const now = performance.now();
    for (const [ownerId, retryAt] of this.#retryAt) if (retryAt <= now) this.#retryAt.delete(ownerId);
  }

  async #publish(event: PendingEvent, queue: OutboxQueue, channel: PublisherChannel): Promise<void> {
    const { clock, logger } = this.#deps;
    if ((await channel.publish(toMessage(event))) === 'accepted') {
      await queue.markAsPublished(event, clock.now());
      this.#noteRecovery();
      return;
    }
    this.#retryAt.set(event.ownerId, performance.now() + UNROUTABLE_RETRY_MS);
    const { id: eventId, type, correlationId } = event;
    logger.error({ eventId, type, correlationId }, 'no queue receives this event: check the RabbitMQ bindings');
  }

  /** Solo después de un avance de verdad: con la cola llena, RabbitMQ deja entrar y rechaza cada evento. */
  #noteRecovery(): void {
    if (this.#backoff.failures > 0) this.#deps.logger.info('publishing events again');
    this.#backoff.reset();
  }
}
