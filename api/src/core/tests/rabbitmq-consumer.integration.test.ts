import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { LogRecorder } from '../../../tests/support/log-recorder.ts';
import { MESSAGING_TURN_TIMEOUT_MS, takeMessagingTurn } from '../../../tests/support/messaging-turn.ts';
import { NetworkLink } from '../../../tests/support/network-link.ts';
import { connectAs } from '../../../tests/support/queue-reader.ts';
import { MalformedMessageError, RabbitMqConsumer, type MessageHandler } from '../messaging/rabbitmq-consumer.ts';
import { rabbitMqPublisher, type PublisherChannel } from '../messaging/rabbitmq-publisher.ts';
import { RabbitMqSubscription } from '../messaging/rabbitmq-subscription.ts';

const WAIT = { timeout: 12_000, interval: 25 };
const QUEUE = 'api.results';
const DEAD_LETTERS = 'api.results.dead';

class Unavailable extends Error {}

let admin: ChannelModel;
let queues: Channel;
let worker: PublisherChannel;
let logs: LogRecorder;
let received: string[];
const running: RabbitMqConsumer[] = [];

beforeAll(takeMessagingTurn, MESSAGING_TURN_TIMEOUT_MS);
beforeAll(async () => {
  admin = await connectAs(inject('rabbitMq').tests);
  queues = await admin.createChannel();
  worker = await rabbitMqPublisher(inject('rabbitMq').worker, 'taskflow.results')();
});
afterEach(async () => {
  await Promise.all(running.splice(0).map(async (consumer) => consumer.stop()));
  await queues.purgeQueue(QUEUE);
  await queues.purgeQueue(DEAD_LETTERS);
});
afterAll(async () => {
  await worker.close();
  await admin.close();
});

/** Empieza a recibir, y anota cada mensaje antes de atenderlo. */
function startConsumer(handler: Partial<MessageHandler> = {}, config = inject('rabbitMq').api): RabbitMqConsumer {
  logs = new LogRecorder();
  received = [];
  const consumer = new RabbitMqConsumer({
    config,
    queue: QUEUE,
    handler: {
      isUnavailable: (error) => error instanceof Unavailable,
      checkAvailable: async () => Promise.resolve(),
      ...handler,
      handle: async (body) => {
        received.push(body);
        await handler.handle?.(body);
      },
    },
    logger: logs.logger,
  });
  running.push(consumer);
  consumer.start();
  return consumer;
}

async function send(...bodies: string[]): Promise<void> {
  for (const body of bodies) {
    const message = { id: crypto.randomUUID(), type: 'report.generated', correlationId: crypto.randomUUID(), body };
    expect(await worker.publish(message)).toBe('accepted');
  }
}

async function deadLetters(): Promise<string[]> {
  const bodies: string[] = [];
  for (;;) {
    const message = await queues.get(DEAD_LETTERS, { noAck: true });
    if (message === false) return bodies;
    bodies.push(message.content.toString());
  }
}

const lines = (level: string): string[] =>
  logs.lines.flatMap(({ level: found, message }) => (found === level && typeof message === 'string' ? [message] : []));

describe('RabbitMqConsumer', () => {
  it('FR-14 receives each message once and in order', async () => {
    await send('1', '2');
    const consumer = startConsumer();
    await expect.poll(() => received, WAIT).toEqual(['1', '2']);
    await send('3');
    await expect.poll(() => received, WAIT).toEqual(['1', '2', '3']);
    await consumer.stop();
    startConsumer();
    await send('4');
    await expect.poll(() => received, WAIT).toEqual(['4']);
  });

  it('sets aside a message that breaks the contract, and goes on with the next one', async () => {
    startConsumer({
      handle: async (body) => {
        if (body === 'broken') throw new MalformedMessageError(['data.counts: missing']);
        return Promise.resolve();
      },
    });
    await send('broken', '2');
    await expect.poll(() => received, WAIT).toEqual(['broken', '2']);
    await expect.poll(deadLetters, WAIT).toEqual(['broken']);
    expect(logs.lines.filter(({ level }) => level === 'error')).toEqual([
      expect.objectContaining({
        message: 'message set aside: it does not follow the contract',
        type: 'report.generated',
        correlationId: expect.any(String) as string,
        problems: ['data.counts: missing'],
      }),
    ]);
  });

  it('tries three times a message that it cannot process, and then sets it aside', async () => {
    startConsumer({
      handle: async (body) => (body === 'bad' ? Promise.reject(new Error('a bug')) : Promise.resolve()),
    });
    await send('bad', '2');
    await expect.poll(() => received, WAIT).toEqual(['bad', 'bad', 'bad', '2']);
    await expect.poll(deadLetters, WAIT).toEqual(['bad']);
    expect(lines('error')).toHaveLength(3);
  });
});

describe('RabbitMqConsumer without the database', () => {
  it('waits for the database as long as it takes, without spending the attempts of the message', async () => {
    let isDown = true;
    const fail = async (): Promise<void> => (isDown ? Promise.reject(new Unavailable('no database')) : undefined);
    startConsumer({ handle: fail });
    await send('1', '2');
    // Un mensaje que falla por su culpa se entrega tres veces.
    await expect.poll(() => received.length, WAIT).toBeGreaterThan(4);
    expect(new Set(received)).toEqual(new Set(['1']));
    // Conectarse no cuenta como volver: cada espera es más larga que la anterior y hay un solo aviso.
    const waits = logs.lines.flatMap(({ retryInMs }) => (retryInMs === undefined ? [] : [Number(retryInMs)]));
    expect(waits[3]).toBeGreaterThanOrEqual(800);
    expect(lines('warn')).toHaveLength(1);
    expect(lines('info')).toEqual([]);

    isDown = false;
    await expect.poll(() => received.at(-1), WAIT).toBe('2');
    expect(lines('info')).toEqual(['receiving messages again']);
    expect(await deadLetters()).toEqual([]);
    expect(lines('error')).toEqual([]);
  });

  it('does not take a message while the database does not answer', async () => {
    let isDown = true;
    startConsumer({ checkAvailable: async () => (isDown ? Promise.reject(new Error('no database')) : undefined) });
    await send('1');
    await expect.poll(() => lines('debug').length, WAIT).toBeGreaterThanOrEqual(2);
    expect(received).toEqual([]);
    isDown = false;
    await expect.poll(() => received, WAIT).toEqual(['1']);
  });
});

describe('RabbitMqConsumer when it loses RabbitMQ', () => {
  it('receives again when RabbitMQ comes back, and reports the outage only once', async () => {
    const config = inject('rabbitMq').api;
    const link = await NetworkLink.open(config);
    startConsumer({}, { ...config, host: link.host, port: link.port });
    await send('1');
    await expect.poll(() => received, WAIT).toEqual(['1']);

    const { port } = link;
    link.close();
    await expect.poll(() => lines('debug').length, WAIT).toBeGreaterThanOrEqual(2);
    expect(lines('warn')).toEqual(['messages are waiting: cannot receive']);
    expect(logs.text).not.toContain(config.password);

    await link.reopen(port);
    // Aunque no haya mensajes: que la cola esté vacía también es una buena noticia.
    await expect.poll(() => lines('info'), WAIT).toEqual(['receiving messages again']);
    await send('2');
    await expect.poll(() => received, WAIT).toEqual(['1', '2']);
    link.close();
  });

  it('says why RabbitMQ closed the channel', async () => {
    const channel = await admin.createChannel();
    const subscription = await RabbitMqSubscription.start(channel, QUEUE, async () => Promise.resolve('done'));
    // Confirmar un mensaje que nunca se entregó es un error grave: RabbitMQ cierra el canal.
    channel.ack({ fields: { deliveryTag: 99 } } as ConsumeMessage);
    const ending = subscription.untilStopped(new AbortController().signal);
    await expect(ending).rejects.toThrow('PRECONDITION_FAILED');
  });
});

describe('RabbitMqConsumer when it stops', () => {
  it('stopping finishes the message in hand and leaves the rest in the queue', async () => {
    const { promise: isWorking, resolve: startedWorking } = Promise.withResolvers<undefined>();
    const { promise: work, resolve: finishWork } = Promise.withResolvers<undefined>();
    const consumer = startConsumer({
      handle: async () => {
        startedWorking(undefined);
        return work;
      },
    });
    await send('1', '2');
    await isWorking;
    const stopped = consumer.stop();
    finishWork(undefined);
    await stopped;
    expect(received).toEqual(['1']);

    startConsumer();
    await expect.poll(() => received, WAIT).toEqual(['2']);
  });
});
