import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { contractProblems } from '../../../tests/support/event-contract.ts';
import type { LogLine } from '../../../tests/support/log-recorder.ts';
import { MESSAGING_TURN_TIMEOUT_MS, takeMessagingTurn } from '../../../tests/support/messaging-turn.ts';
import { Person } from '../../../tests/support/person.ts';
import { QueueReader } from '../../../tests/support/queue-reader.ts';
import { TestApp } from '../../../tests/support/test-app.ts';
import type { UserId } from '../../shared/domain/user-id.ts';
import { UuidV7Generator } from '../ids/uuid-v7-generator.ts';
import {
  rabbitMqPublisher,
  type OpenPublisherChannel,
  type PublisherChannel,
} from '../messaging/rabbitmq-publisher.ts';
import { KyselyEventRecorder } from '../outbox/kysely-event-recorder.ts';
import { OutboxPublisher } from '../outbox/outbox-publisher.ts';

const WAIT = { timeout: 10_000, interval: 25 };

let app: TestApp;
let person: Person;
const running: OutboxPublisher[] = [];

beforeAll(takeMessagingTurn, MESSAGING_TURN_TIMEOUT_MS);
beforeAll(async () => {
  app = await TestApp.start();
});
beforeEach(async () => {
  person = await Person.signUp(app.server);
});
afterEach(async () => {
  await Promise.all(running.splice(0).map(async (publisher) => publisher.stop()));
});
afterAll(async () => {
  await app.stop();
});

function startPublisher(openChannel: OpenPublisherChannel): OutboxPublisher {
  const clock = { now: () => app.now };
  const publisher = new OutboxPublisher({ database: app.database, openChannel, clock, logger: app.logs.logger });
  running.push(publisher);
  publisher.start();
  return publisher;
}

/** Un canal de mentira que anota a quién pertenece cada mensaje, para provocar lo que RabbitMQ casi nunca hace. */
function channelThat(publish: (ownerId: string) => ReturnType<PublisherChannel['publish']>): PublisherChannel {
  return {
    publish: async ({ body }) => publish((JSON.parse(body) as { ownerId: string }).ownerId),
    close: async () => Promise.resolve(),
  };
}

async function waitingEvents(ownerId: string): Promise<number> {
  const { rows } = await sql<{ waiting: string }>`
    SELECT count(*) AS waiting FROM outbox_events WHERE user_id = ${ownerId} AND published_at IS NULL`.execute(
    app.database,
  );
  return Number(rows[0]?.waiting);
}

let queue: QueueReader;
const received = (): number[] => queue.of(person.id).map(({ body }) => body.sequence);

function readTheQueue(): void {
  beforeAll(async () => {
    queue = await QueueReader.open(inject('rabbitMq').worker, 'worker.events');
  });
  afterAll(async () => {
    await queue.close();
  });
}

describe('publishing to RabbitMQ', () => {
  readTheQueue();

  it('FR-12 BR-06 delivers each change in order, in the form that the contract promises', async () => {
    startPublisher(rabbitMqPublisher(inject('rabbitMq').api, 'taskflow.events'));
    const { id } = await person.createTask('Llamar', { description: 'No sale de la API' });
    await person.send('PATCH', `/tasks/${id}`, { payload: { version: 1, title: 'Escribir' } });
    await person.moveTask(id, 'in_progress', 'completed');
    // También con el identificador en mayúsculas, que es el mismo.
    await person.send('DELETE', `/tasks/${id.toUpperCase()}`);
    await expect.poll(received, WAIT).toEqual([1, 2, 3, 4, 5]);

    const problemsOf = await contractProblems('api-to-worker');
    for (const { body, ...envelope } of queue.of(person.id)) {
      expect(problemsOf(body)).toBeNull();
      expect(envelope).toEqual({
        routingKey: body.type,
        messageId: body.id,
        correlationId: body.correlationId,
        isPersistent: true,
      });
    }
    expect(JSON.stringify(queue.of(person.id))).not.toContain('No sale de la API');
  });

  it('erases the content of an event once it is delivered, because it has titles', async () => {
    startPublisher(rabbitMqPublisher(inject('rabbitMq').api, 'taskflow.events'));
    await person.createTask('Llamar');
    await expect.poll(async () => waitingEvents(person.id), WAIT).toBe(0);
    const { rows } = await sql`SELECT payload FROM outbox_events WHERE user_id = ${person.id}`.execute(app.database);
    expect(rows).toEqual([{ payload: null }]);
  });

  it('FR-12 people keep working while RabbitMQ is down, and everything arrives when it is back', async () => {
    const config = inject('rabbitMq').api;
    let port = 1;
    startPublisher(async () => rabbitMqPublisher({ ...config, port }, 'taskflow.events')());
    await expect.poll(() => app.logs.text, WAIT).toContain('events are waiting');
    for (const title of ['1', '2', '3']) await person.createTask(title);
    expect(await waitingEvents(person.id)).toBe(3);

    ({ port } = config);
    await expect.poll(received, WAIT).toEqual([1, 2, 3]);
    // El aviso sale un instante después de que llega el último evento.
    await expect.poll(() => app.logs.text, WAIT).toContain('publishing events again');
    expect(app.logs.text).not.toContain(config.password);
  });
});

describe('OutboxPublisher when no queue receives an event', () => {
  it('FR-12 an event that no queue receives holds back only its owner, and is tried again', async () => {
    const other = await Person.signUp(app.server);
    const attempts: string[] = [];
    let isBroken = true;
    for (const title of ['1', '2']) await person.createTask(title);
    startPublisher(async () =>
      Promise.resolve(
        channelThat(async (ownerId) => {
          attempts.push(ownerId);
          return Promise.resolve(isBroken && ownerId === person.id ? 'unroutable' : 'accepted');
        }),
      ),
    );
    await expect.poll(() => attempts, WAIT).toContain(person.id);
    await other.createTask('3');
    await expect.poll(async () => waitingEvents(other.id), WAIT).toBe(0);
    // Los dos salieron juntos. Si la otra persona hubiera tenido que esperar el reintento, aquí habría más.
    const ofBoth = attempts.filter((ownerId) => [person.id, other.id].includes(ownerId));
    expect(ofBoth).toEqual([person.id, person.id, other.id]);
    const warnings = app.logs.lines.filter(
      ({ message }) => message === 'no queue receives this event: check the RabbitMQ bindings',
    );
    expect(warnings).toHaveLength(1);

    isBroken = false;
    await expect.poll(async () => waitingEvents(person.id), WAIT).toBe(0);
  });
});

describe('OutboxPublisher when RabbitMQ rejects an event', () => {
  it('FR-12 an event that RabbitMQ rejects is not lost, and the ones it accepted are not sent again', async () => {
    const attempts: number[] = [];
    let isRejected = true;
    for (const title of ['1', '2', '3']) await person.createTask(title);
    startPublisher(async () =>
      Promise.resolve({
        publish: async ({ body }) => {
          const { ownerId, sequence } = JSON.parse(body) as { ownerId: string; sequence: number };
          if (ownerId === person.id) attempts.push(sequence);
          if (ownerId === person.id && sequence === 2 && isRejected) throw new Error('message nacked');
          return Promise.resolve('accepted');
        },
        close: async () => Promise.resolve(),
      }),
    );
    await expect.poll(() => attempts, WAIT).toEqual([1, 2, 3, 2]);
    expect(await waitingEvents(person.id)).toBe(1);

    isRejected = false;
    await expect.poll(async () => waitingEvents(person.id), WAIT).toBe(0);
    expect(new Set(attempts.slice(3))).toEqual(new Set([2]));
  });

  it('FR-12 waits longer each time that RabbitMQ rejects an event, and reports the outage once', async () => {
    const linesBefore = app.logs.lines.length;
    const outage = (): LogLine[] => app.logs.lines.slice(linesBefore).filter(({ service }) => service === 'api');
    await person.createTask('1');
    startPublisher(async () =>
      Promise.resolve({
        publish: async () => Promise.reject(new Error('message nacked')),
        close: async () => Promise.resolve(),
      }),
    );
    const waits = (): number[] =>
      outage().flatMap(({ retryInMs }) => (retryInMs === undefined ? [] : [Number(retryInMs)]));
    await expect.poll(() => waits().length, WAIT).toBeGreaterThanOrEqual(4);
    // Cada espera es al menos la mitad de su tope, y el tope se duplica: la cuarta pasa siempre de 800.
    expect(waits()[3]).toBeGreaterThanOrEqual(800);
    expect(outage().filter(({ level }) => level === 'warn')).toHaveLength(1);
    expect(outage().map(({ message }) => message)).not.toContain('publishing events again');
  });
});

describe('OutboxPublisher sending and stopping', () => {
  it('FR-12 only one copy of the API publishes, and another takes over when it stops', async () => {
    const opened: string[] = [];
    const openAs = (name: string) => async (): Promise<PublisherChannel> => {
      opened.push(name);
      return Promise.resolve(channelThat(async () => Promise.resolve('accepted')));
    };
    const first = startPublisher(openAs('first'));
    await expect.poll(() => opened, WAIT).toEqual(['first']);
    startPublisher(openAs('second'));
    await person.createTask('1');
    await expect.poll(async () => waitingEvents(person.id), WAIT).toBe(0);
    expect(opened).toEqual(['first']);

    await first.stop();
    await person.createTask('2');
    await expect.poll(async () => waitingEvents(person.id), WAIT).toBe(0);
    expect(opened).toEqual(['first', 'second']);
  });

  it('FR-12 sends a batch without waiting for each answer, and stopping finishes it and takes no other', async () => {
    const { promise: isSent, resolve: sentBoth } = Promise.withResolvers<undefined>();
    const { promise: confirmation, resolve: confirm } = Promise.withResolvers<'accepted'>();
    let sent = 0;
    for (const title of ['1', '2']) await person.createTask(title);
    const publisher = startPublisher(async () =>
      Promise.resolve(
        channelThat(async (ownerId) => {
          if (ownerId !== person.id) return 'accepted';
          sent += 1;
          if (sent === 2) sentBoth(undefined);
          return confirmation;
        }),
      ),
    );
    await isSent;
    await person.createTask('3');
    const stopped = publisher.stop();
    confirm('accepted');
    await stopped;
    expect([sent, await waitingEvents(person.id)]).toEqual([2, 1]);
  });
});

describe('KyselyEventRecorder', () => {
  const event = { type: 'task.deleted', taskId: null, data: {}, occurredAt: new Date('2026-12-29T14:00:00.000Z') };

  async function record(afterwards: () => void = () => undefined): Promise<void> {
    const ids = new UuidV7Generator({ now: () => app.now });
    await app.database.transaction().execute(async (transaction) => {
      const recorder = await KyselyEventRecorder.lockOwner(transaction, person.id as UserId, ids);
      await recorder.record(event);
      afterwards();
    });
  }

  it('FR-12 a change that was not saved does not leave an event or use a number', async () => {
    const failed = record(() => {
      throw new Error('the change could not be saved');
    });
    await expect(failed).rejects.toThrow('the change could not be saved');
    await record();
    const { rows } = await sql`SELECT sequence FROM outbox_events WHERE user_id = ${person.id}`.execute(app.database);
    expect(rows).toEqual([{ sequence: '1' }]);
  });
});
