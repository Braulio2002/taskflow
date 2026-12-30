import type { Channel, ChannelModel } from 'amqplib';
import type { RabbitMqConfig } from '../config/config.ts';
import { closeConnection, ignoreRepeatedFailure, openConnection } from '../messaging/rabbitmq-connection.ts';

export interface DeadLetters {
  readonly 'worker.events.dead': number;
  readonly 'api.results.dead': number;
}

/** La conexión con la que se miran las métricas de RabbitMQ. Se abre al primer pedido y se conserva. */
export class RabbitMqProbe {
  readonly #config: RabbitMqConfig;
  #connecting: Promise<ChannelModel> | undefined;

  constructor(config: RabbitMqConfig) {
    this.#config = config;
  }

  /** Falla si RabbitMQ no abre un canal. */
  ping(): Promise<true> {
    return this.#onChannel(() => Promise.resolve(true));
  }

  /**
   * Cuenta lo que espera en las colas de muertos sin sacar nada, preguntando si la cola existe. RabbitMQ lo permite a
   * quien tenga algún permiso sobre ella: alcanza con `write`, que no deja leer ni borrar sus mensajes.
   */
  countDeadLetters(): Promise<DeadLetters> {
    return this.#onChannel(async (channel) => ({
      'worker.events.dead': (await channel.checkQueue('worker.events.dead')).messageCount,
      'api.results.dead': (await channel.checkQueue('api.results.dead')).messageCount,
    }));
  }

  async close(): Promise<void> {
    const connection = await this.#connecting?.catch(() => undefined);
    this.#connecting = undefined;
    if (connection !== undefined) await closeConnection(connection);
  }

  async #onChannel<Result>(use: (channel: Channel) => Promise<Result>): Promise<Result> {
    const connection = await this.#connected();
    const channel = await connection.createChannel();
    // Una cola que falta o no se puede mirar cierra el canal, no la conexión: el motivo llega a quien preguntó.
    channel.on('error', ignoreRepeatedFailure);
    const result = await use(channel);
    await channel.close();
    return result;
  }

  #connected(): Promise<ChannelModel> {
    this.#connecting ??= this.#open().catch((error: unknown) => {
      this.#connecting = undefined;
      throw error;
    });
    return this.#connecting;
  }

  async #open(): Promise<ChannelModel> {
    const connection = await openConnection(this.#config, 'metrics');
    // Si se cae, el próximo pedido abre otra.
    connection.on('close', () => {
      this.#connecting = undefined;
    });
    return connection;
  }
}
