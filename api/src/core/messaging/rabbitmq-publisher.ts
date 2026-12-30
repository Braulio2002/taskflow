import type { ChannelModel, ConfirmChannel } from 'amqplib';
import type { RabbitMqConfig } from '../config/config.ts';
import { closeConnection, openConnection, rememberCloseReason } from './rabbitmq-connection.ts';

const CONFIRM_TIMEOUT_MS = 5000;

export interface OutgoingMessage {
  readonly id: string;
  /** También es la clave de ruta. */
  readonly type: string;
  readonly correlationId: string;
  readonly body: string;
}

/** `unroutable`: RabbitMQ lo recibió, pero ninguna cola lo quiere. */
export type PublishOutcome = 'accepted' | 'unroutable';

export interface PublisherChannel {
  /**
   * Falla si RabbitMQ no lo acepta o no contesta a tiempo. Entonces puede haber llegado o no: hay que repetirlo.
   * Se puede enviar otro sin esperar la respuesta de este: salen en el orden en que se piden.
   */
  publish(message: OutgoingMessage): Promise<PublishOutcome>;
  close(): Promise<void>;
}

export type OpenPublisherChannel = () => Promise<PublisherChannel>;

export function rabbitMqPublisher(config: RabbitMqConfig, exchange: string): OpenPublisherChannel {
  return async () => {
    const connection = await openConnection(config, 'publisher');
    try {
      return new RabbitMqPublisherChannel(connection, await connection.createConfirmChannel(), exchange);
    } catch (error) {
      await closeConnection(connection);
      throw error;
    }
  };
}

class RabbitMqPublisherChannel implements PublisherChannel {
  readonly #connection: ChannelModel;
  readonly #channel: ConfirmChannel;
  readonly #exchange: string;
  readonly #returned = new Set<string>();
  readonly #closeReason: () => Error | undefined;

  constructor(connection: ChannelModel, channel: ConfirmChannel, exchange: string) {
    this.#connection = connection;
    this.#channel = channel;
    this.#exchange = exchange;
    this.#closeReason = rememberCloseReason(channel);
    channel.on('return', ({ properties }) => {
      this.#returned.add(String(properties.messageId));
    });
  }

  async publish(message: OutgoingMessage): Promise<PublishOutcome> {
    try {
      await this.#sendAndConfirm(message);
    } catch (error) {
      throw this.#closeReason() ?? error;
    }
    // El aviso de devolución siempre llega antes que la confirmación.
    return this.#returned.delete(message.id) ? 'unroutable' : 'accepted';
  }

  #sendAndConfirm({ id, type, correlationId, body }: OutgoingMessage): Promise<void> {
    const options = {
      messageId: id,
      type,
      correlationId,
      contentType: 'application/json',
      persistent: true,
      // Sin esto, RabbitMQ confirma también lo que descarta por no tener a dónde llevarlo (ADR 0002).
      mandatory: true,
    };
    return new Promise((resolve, reject) => {
      this.#channel.publish(this.#exchange, type, Buffer.from(body), options, (error: Error | null) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      });
      const timer = setTimeout(() => {
        reject(new Error('RabbitMQ did not confirm the message in time'));
      }, CONFIRM_TIMEOUT_MS);
    });
  }

  close(): Promise<void> {
    return closeConnection(this.#connection);
  }
}
