import type { ChannelModel } from 'amqplib';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { NetworkLink } from '../../../tests/support/network-link.ts';
import { connectAs } from '../../../tests/support/queue-reader.ts';
import { rabbitMqPublisher, type OutgoingMessage, type PublisherChannel } from '../messaging/rabbitmq-publisher.ts';

const CONFIRM_TIMEOUT_MS = 5000;

const newMessage = (): OutgoingMessage => ({
  id: crypto.randomUUID(),
  type: 'task.created',
  correlationId: crypto.randomUUID(),
  body: '{}',
});

// Arma los intercambios de cada prueba con un usuario que el sistema real no tiene.
let admin: ChannelModel;
let channel: PublisherChannel | undefined;
beforeAll(async () => {
  admin = await connectAs(inject('rabbitMq').tests);
});
afterEach(async () => {
  vi.useRealTimers();
  await channel?.close();
  channel = undefined;
});
afterAll(async () => {
  await admin.close();
});

async function openOn(exchange: string): Promise<PublisherChannel> {
  channel = await rabbitMqPublisher(inject('rabbitMq').tests, exchange)();
  return channel;
}

describe('RabbitMQ publisher channel', () => {
  it('FR-12 knows when no queue received a message, although RabbitMQ confirms it', async () => {
    const exchange = `unbound-${crypto.randomUUID()}`;
    const setup = await admin.createChannel();
    await setup.assertExchange(exchange, 'topic', { autoDelete: true });
    const publisher = await openOn(exchange);
    expect(await publisher.publish(newMessage())).toBe('unroutable');

    const { queue } = await setup.assertQueue('', { exclusive: true });
    await setup.bindQueue(queue, exchange, '#');
    expect(await publisher.publish(newMessage())).toBe('accepted');
  });

  it('FR-12 fails when the queue is full and rejects the message', async () => {
    const exchange = `full-${crypto.randomUUID()}`;
    const setup = await admin.createChannel();
    await setup.assertExchange(exchange, 'topic', { autoDelete: true });
    const { queue } = await setup.assertQueue('', {
      exclusive: true,
      arguments: { 'x-max-length': 1, 'x-overflow': 'reject-publish' },
    });
    await setup.bindQueue(queue, exchange, '#');
    const publisher = await openOn(exchange);
    expect(await publisher.publish(newMessage())).toBe('accepted');
    await expect(publisher.publish(newMessage())).rejects.toThrow('nacked');
  });

  it('NFR-08 the API can write only to its own exchange', async () => {
    channel = await rabbitMqPublisher(inject('rabbitMq').api, 'taskflow.results')();
    await expect(channel.publish(newMessage())).rejects.toThrow('ACCESS_REFUSED');
  });
});

describe('RabbitMQ publisher channel when something fails', () => {
  it('fails when RabbitMQ stops answering, instead of waiting forever', async () => {
    const config = inject('rabbitMq').api;
    const link = await NetworkLink.open(config);
    channel = await rabbitMqPublisher({ ...config, host: link.host, port: link.port }, 'taskflow.events')();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const messageArrived = link.silence();
    const publication = channel.publish(newMessage());
    const failure = expect(publication).rejects.toThrow('did not confirm');
    await messageArrived;
    await vi.advanceTimersByTimeAsync(CONFIRM_TIMEOUT_MS);
    await failure;
    vi.useRealTimers();
    link.close();
  });

  it('fails to open with a wrong password, or if nobody answers', async () => {
    const config = inject('rabbitMq').api;
    await expect(rabbitMqPublisher({ ...config, password: 'wrong' }, 'taskflow.events')()).rejects.toThrow('403');
    await expect(rabbitMqPublisher({ ...config, port: 1 }, 'taskflow.events')()).rejects.toMatchObject({
      code: 'ECONNREFUSED',
    });
  });
});
