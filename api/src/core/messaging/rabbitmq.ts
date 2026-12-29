import { connect, type ChannelModel, type ConfirmChannel } from 'amqplib';
import type { RabbitMqConfig } from '../config/config.ts';
import { pause } from '../time/backoff.ts';

const CONNECT_TIMEOUT_MS = 5000;
const CONFIRM_TIMEOUT_MS = 5000;
const CLOSE_TIMEOUT_MS = 1000;
// Sin latidos, una red cortada en silencio no se nota nunca.
const HEARTBEAT_SECONDS = 10;

export interface OutgoingMessage {
  readonly id: string;
  /** También es la clave de ruta. */
  readonly type: string;
  readonly correlationId: string;
  readonly body: string;
}

/** `unroutable`: RabbitMQ lo recibió, pero ninguna cola lo quiere. */
type PublishOutcome = 'accepted' | 'unroutable';

export interface PublisherChannel {
  /** Falla si RabbitMQ no lo acepta o no contesta a tiempo. Entonces puede haber llegado o no: hay que repetirlo. */
  publish(message: OutgoingMessage): Promise<PublishOutcome>;
  close(): Promise<void>;
}

export type OpenPublisherChannel = () => Promise<PublisherChannel>;

export function rabbitMqPublisher(config: RabbitMqConfig, exchange: string): OpenPublisherChannel {
  return async () => {
    const connection = await openConnection(config);
    try {
      return new RabbitMqPublisherChannel(connection, await connection.createConfirmChannel(), exchange);
    } catch (error) {
      await closeConnection(connection);
      throw error;
    }
  };
}

async function openConnection({ host, port, vhost, user, password }: RabbitMqConfig): Promise<ChannelModel> {
  const connection = await connect(
    { hostname: host, port, vhost, username: user, password, heartbeat: HEARTBEAT_SECONDS },
    // Cada mensaje espera la confirmación del anterior, así que juntar paquetes solo agregaría demora.
    { timeout: CONNECT_TIMEOUT_MS, noDelay: true, clientProperties: { connection_name: 'taskflow-api publisher' } },
  );
  // Sin quien escuche este evento, Node termina el proceso.
  connection.on('error', ignoreRepeatedFailure);
  return connection;
}

function ignoreRepeatedFailure(): void {
  // El mismo fallo le llega a la publicación en curso, o a la siguiente. Ahí se registra y se reintenta.
}

/** Cerrar bien le ahorra trabajo a RabbitMQ, pero no se espera a uno que ya no contesta. */
async function closeConnection(connection: ChannelModel): Promise<void> {
  const timeout = new AbortController();
  const closed = connection.close().catch(ignoreRepeatedFailure);
  await Promise.race([closed, pause(CLOSE_TIMEOUT_MS, timeout.signal)]);
  timeout.abort();
}

class RabbitMqPublisherChannel implements PublisherChannel {
  readonly #connection: ChannelModel;
  readonly #channel: ConfirmChannel;
  readonly #exchange: string;
  readonly #returned = new Set<string>();

  constructor(connection: ChannelModel, channel: ConfirmChannel, exchange: string) {
    this.#connection = connection;
    this.#channel = channel;
    this.#exchange = exchange;
    channel.on('error', ignoreRepeatedFailure);
    channel.on('return', ({ properties }) => {
      this.#returned.add(String(properties.messageId));
    });
  }

  async publish(message: OutgoingMessage): Promise<PublishOutcome> {
    await this.#sendAndConfirm(message);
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
