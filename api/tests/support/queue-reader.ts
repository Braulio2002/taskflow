import { connect, type ChannelModel } from 'amqplib';
import type { RabbitMqConfig } from '../../src/core/config/config.ts';

export interface ReceivedMessage {
  readonly routingKey: string;
  readonly messageId: string | undefined;
  readonly correlationId: string | undefined;
  readonly isPersistent: boolean;
  readonly body: Readonly<Record<'id' | 'type' | 'ownerId' | 'correlationId', string>> & { readonly sequence: number };
}

export async function connectAs({ host, port, vhost, user, password }: RabbitMqConfig): Promise<ChannelModel> {
  return connect({ hostname: host, port, vhost, username: user, password });
}

/** Hace de worker: recibe todo lo que llega a su cola, con el usuario y los permisos del worker. */
export class QueueReader {
  readonly #connection: ChannelModel;
  readonly #messages: ReceivedMessage[] = [];

  private constructor(connection: ChannelModel) {
    this.#connection = connection;
  }

  static async open(config: RabbitMqConfig, queue: string): Promise<QueueReader> {
    const reader = new QueueReader(await connectAs(config));
    const channel = await reader.#connection.createChannel();
    await channel.consume(queue, (message) => {
      if (message === null) return;
      const properties: { messageId?: string; correlationId?: string; deliveryMode?: number } = message.properties;
      reader.#messages.push({
        routingKey: message.fields.routingKey,
        messageId: properties.messageId,
        correlationId: properties.correlationId,
        isPersistent: properties.deliveryMode === 2,
        body: JSON.parse(message.content.toString()) as ReceivedMessage['body'],
      });
      channel.ack(message);
    });
    return reader;
  }

  /** Solo los de una persona: en la misma cola están los que dejan las demás pruebas. */
  of(ownerId: string): ReceivedMessage[] {
    return this.#messages.filter(({ body }) => body.ownerId === ownerId);
  }

  async close(): Promise<void> {
    await this.#connection.close();
  }
}
