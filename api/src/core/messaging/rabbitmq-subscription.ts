import type { Channel, ConsumeMessage } from 'amqplib';
import { ignoreRepeatedFailure, rememberCloseReason } from './rabbitmq-connection.ts';

/**
 * `set-aside`: va directo a la cola de muertos. `retry`: vuelve a la cola, y gasta uno de sus intentos.
 * `give-back`: vuelve sin gastarlo, y no se recibe más.
 */
export type Verdict = 'done' | 'set-aside' | 'retry' | 'give-back';

type Attend = (message: ConsumeMessage) => Promise<Verdict>;

/** Una suscripción a una cola, de un mensaje a la vez. Dura hasta que se pide parar o hasta que algo la corta. */
export class RabbitMqSubscription {
  readonly #channel: Channel;
  readonly #attend: Attend;
  readonly #ended = Promise.withResolvers<undefined>();
  #consumerTag: string | undefined;
  #inHand = Promise.resolve();

  private constructor(channel: Channel, attend: Attend) {
    this.#channel = channel;
    this.#attend = attend;
  }

  static async start(channel: Channel, queue: string, attend: Attend): Promise<RabbitMqSubscription> {
    const subscription = new RabbitMqSubscription(channel, attend);
    const closeReason = rememberCloseReason(channel);
    channel.on('close', () => {
      subscription.#ended.reject(closeReason() ?? new Error('RabbitMQ closed the channel'));
    });
    // Puede cortarse antes de que alguien la espere, y una promesa rechazada sin dueño termina el proceso.
    subscription.#ended.promise.catch(ignoreRepeatedFailure);
    await channel.prefetch(1);
    const { consumerTag } = await channel.consume(queue, (message) => {
      subscription.#receive(message);
    });
    subscription.#consumerTag = consumerTag;
    return subscription;
  }

  /** Falla si se cortó. Al volver, o al fallar, no queda ningún mensaje a medio atender. */
  async untilStopped(stopping: AbortSignal): Promise<void> {
    const stop = (): void => {
      this.#ended.resolve(undefined);
    };
    stopping.addEventListener('abort', stop, { once: true });
    if (stopping.aborted) stop();
    try {
      await this.#ended.promise;
      await this.#stopReceiving();
    } finally {
      stopping.removeEventListener('abort', stop);
      await this.#inHand;
    }
  }

  #receive(message: ConsumeMessage | null): void {
    if (message === null) this.#ended.reject(new Error('RabbitMQ cancelled the subscription'));
    else this.#inHand = this.#process(message).catch(this.#ended.reject);
  }

  async #process(message: ConsumeMessage): Promise<void> {
    const verdict = await this.#attend(message);
    switch (verdict) {
      case 'done':
        this.#channel.ack(message);
        return;
      case 'set-aside':
        this.#channel.reject(message, false);
        return;
      case 'retry':
        this.#channel.reject(message, true);
        return;
      case 'give-back':
        await this.#stopReceiving();
        this.#channel.nack(message, false, true);
        throw new Error('something the messages need is not available');
    }
  }

  /**
   * Siempre antes de cerrar. Si no, RabbitMQ entrega otro mensaje por el mismo canal, y cerrarlo con ese mensaje en la
   * mano le gasta un intento (ADR 0004).
   */
  async #stopReceiving(): Promise<void> {
    if (this.#consumerTag === undefined) return;
    const tag = this.#consumerTag;
    this.#consumerTag = undefined;
    await this.#channel.cancel(tag);
  }
}
