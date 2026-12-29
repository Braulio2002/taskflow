import { inject } from 'vitest';
import { rabbitMqPublisher, type PublisherChannel } from '../../src/core/messaging/rabbitmq-publisher.ts';
import { QueueReader, type ReceivedMessage } from './queue-reader.ts';

interface Answer {
  readonly ownerId: string;
  readonly type: string;
  readonly data: object;
  /** El mensaje al que contesta. */
  readonly to: ReceivedMessage['body'];
}

/** Hace de worker, con su usuario y sus permisos: recibe los eventos y contesta lo que se le pida. */
export class WorkerDouble {
  readonly #events: QueueReader;
  readonly #results: PublisherChannel;

  private constructor(events: QueueReader, results: PublisherChannel) {
    this.#events = events;
    this.#results = results;
  }

  static async start(): Promise<WorkerDouble> {
    const { worker } = inject('rabbitMq');
    const events = await QueueReader.open(worker, 'worker.events');
    return new WorkerDouble(events, await rabbitMqPublisher(worker, 'taskflow.results')());
  }

  receivedFrom(ownerId: string): ReceivedMessage['body'][] {
    return this.#events.of(ownerId).map(({ body }) => body);
  }

  /** Devuelve el mensaje que envió. */
  async answer({ ownerId, type, data, to }: Answer): Promise<object> {
    const { correlationId, id: causationId } = to;
    const id = crypto.randomUUID();
    const occurredAt = '2026-12-28T14:00:01.000Z';
    const message = { id, type, schema: 1, occurredAt, ownerId, correlationId, causationId, data };
    await this.#results.publish({ id, type, correlationId, body: JSON.stringify(message) });
    return message;
  }

  async stop(): Promise<void> {
    await this.#events.close();
    await this.#results.close();
  }
}
