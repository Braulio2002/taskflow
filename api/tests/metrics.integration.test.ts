import type { Channel, ChannelModel } from 'amqplib';
import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { MESSAGING_TURN_TIMEOUT_MS, takeMessagingTurn } from './support/messaging-turn.ts';
import { NetworkLink } from './support/network-link.ts';
import { Person } from './support/person.ts';
import { connectAs } from './support/queue-reader.ts';
import { TestApp } from './support/test-app.ts';

const WAIT = { timeout: 10_000, interval: 50 };
const DAY_MS = 86_400_000;

async function scrape(app: TestApp): Promise<string> {
  const response = await app.server.inject('/metrics');
  expect(response.statusCode).toBe(200);
  return response.body;
}

/** El valor de una serie, o `undefined` si no está. */
function valueOf(metrics: string, series: string): number | undefined {
  const line = metrics.split('\n').find((candidate) => candidate.startsWith(`${series} `));
  return line === undefined ? undefined : Number(line.slice(series.length + 1));
}

const upOf = (metrics: string, dependency: string): number | undefined =>
  valueOf(metrics, `taskflow_dependency_up{dependency="${dependency}"}`);

async function markReady(app: TestApp, reportId: string, secondsFromNow: number): Promise<void> {
  const readyAt = new Date(app.now.getTime() + secondsFromNow * 1000);
  await sql`UPDATE reports SET calculated_at = ${readyAt}, ready_at = ${readyAt}, result = '{}'
    WHERE id = ${reportId}`.execute(app.database);
}

// Las colas de muertos y los eventos sin enviar son de todas las pruebas: mientras se miran, nadie más los toca.
beforeAll(takeMessagingTurn, MESSAGING_TURN_TIMEOUT_MS);

let app: TestApp;
let tester: ChannelModel;
let channel: Channel;

function startFarInTime(): void {
  beforeAll(async () => {
    app = await TestApp.start();
    // Ninguna otra prueba llega tan lejos en el tiempo: los reportes de la última hora son solo los de aquí.
    app.advance(1000 * DAY_MS);
    tester = await connectAs(inject('rabbitMq').tests);
    channel = await tester.createChannel();
  });
  afterAll(async () => {
    await tester.close();
    await app.stop();
  });
}

describe('GET /metrics', () => {
  startFarInTime();

  it('counts requests by route and tells nothing about who made them', async () => {
    const person = await Person.signUp(app.server);
    const task = await person.createTask('private-marker');
    await person.send('GET', `/tasks/${task.id}`);

    await scrape(app);
    const response = await app.server.inject('/metrics');

    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('route="/api/v1/tasks/:id",status="200"');
    expect(response.body).not.toContain('route="/metrics"');
    expect(response.body).toContain('process_cpu_seconds_total');
    for (const secret of ['private-marker', task.id, person.id, '@example.com']) {
      expect(response.body).not.toContain(secret);
    }
  });

  it('is not part of the contract', async () => {
    await app.server.ready();

    expect(JSON.stringify(app.server.swagger())).not.toContain('/metrics');
  });

  it('shows the database pool and both dependencies up', async () => {
    const metrics = await scrape(app);

    expect(valueOf(metrics, 'taskflow_database_connections_max')).toBe(10);
    for (const state of ['in_use', 'idle', 'waiting']) {
      expect(valueOf(metrics, `taskflow_database_connections{state="${state}"}`)).toBeTypeOf('number');
    }
    expect([upOf(metrics, 'postgresql'), upOf(metrics, 'rabbitmq')]).toEqual([1, 1]);
  });
});

describe('GET /metrics of events and reports', () => {
  startFarInTime();

  it('shows how many events wait and how old the oldest one is', async () => {
    const person = await Person.signUp(app.server);
    await person.createTask('waiting to be sent');
    app.advance(90_000);

    const metrics = await scrape(app);

    expect(valueOf(metrics, 'taskflow_outbox_pending_events')).toBeGreaterThanOrEqual(1);
    expect(valueOf(metrics, 'taskflow_outbox_oldest_pending_event_seconds')).toBeGreaterThanOrEqual(90);
  });

  it('counts the reports of the last hour, and a late one does not count as ready', async () => {
    app.advance(DAY_MS);
    const requestAsSomeone = async () => (await Person.signUp(app.server)).requestReport();
    const onTime = await requestAsSomeone();
    const late = await requestAsSomeone();
    await requestAsSomeone();
    await markReady(app, onTime.id, 5);
    await markReady(app, late.id, 45);
    app.advance(60_000);
    await requestAsSomeone();

    const metrics = await scrape(app);

    const count = (outcome: string) => valueOf(metrics, `taskflow_recent_reports{outcome="${outcome}"}`);
    expect([count('ready'), count('failed'), count('in_progress')]).toEqual([1, 2, 1]);
  });
});

describe('GET /metrics of the dead letters', () => {
  startFarInTime();

  it('keeps RabbitMQ up when the dead letter queues cannot be looked at', async () => {
    // El worker no tiene ningún permiso sobre la cola de muertos de la API.
    const other = await TestApp.start({ rabbitMq: inject('rabbitMq').worker });

    const metrics = await scrape(other);
    await other.stop();

    expect(upOf(metrics, 'rabbitmq')).toBe(1);
    expect(metrics).not.toContain('taskflow_dead_letters');
    expect(other.logs.text).toContain('ACCESS_REFUSED');
  });

  it('counts the dead letters with a user that cannot read them', async () => {
    await channel.purgeQueue('worker.events.dead');
    await channel.purgeQueue('api.results.dead');
    channel.sendToQueue('api.results.dead', Buffer.from('{}'));
    channel.sendToQueue('api.results.dead', Buffer.from('{}'));

    await expect
      .poll(async () => valueOf(await scrape(app), 'taskflow_dead_letters{queue="api.results.dead"}'), WAIT)
      .toBe(2);
    expect(valueOf(await scrape(app), 'taskflow_dead_letters{queue="worker.events.dead"}')).toBe(0);

    const asApi = await connectAs(inject('rabbitMq').api);
    const forbidden = await asApi.createChannel();
    forbidden.on('error', () => undefined);
    await expect(forbidden.get('api.results.dead')).rejects.toThrow('ACCESS_REFUSED');
    await asApi.close();
    await channel.purgeQueue('api.results.dead');
  });
});

let link: NetworkLink;

function closeTheLinkAfterEach(): void {
  afterEach(async () => {
    link.close();
    await app.stop();
  });
}

describe('GET /metrics during an outage of PostgreSQL', () => {
  closeTheLinkAfterEach();

  const refuse = (): void => {
    link.close();
  };
  // La promesa de `silence` espera la primera consulta que se quede sin respuesta, así que aquí no se espera.
  const mute = (): void => {
    void link.silence();
  };

  beforeEach(async () => {
    link = await NetworkLink.open(inject('database'));
    app = await TestApp.start({ databaseAddress: { host: link.host, port: link.port } });
  });

  it.each([
    ['refuses connections', refuse],
    ['stops answering', mute],
  ])('answers without the metrics it cannot read when it %s', async (_outage, cut) => {
    await scrape(app);
    cut();

    const metrics = await scrape(app);

    expect([upOf(metrics, 'postgresql'), upOf(metrics, 'rabbitmq')]).toEqual([0, 1]);
    expect(metrics).not.toContain('taskflow_outbox_');
    expect(metrics).not.toContain('taskflow_recent_reports');
    expect(metrics).toContain('taskflow_dead_letters{');
    expect(metrics).toContain('taskflow_database_connections_max 10');
    expect(app.logs.text).toContain('metrics are missing: cannot read');
  });
});

describe('GET /metrics during an outage of RabbitMQ', () => {
  closeTheLinkAfterEach();

  beforeEach(async () => {
    link = await NetworkLink.open(inject('rabbitMq').api);
    app = await TestApp.start({ rabbitMq: { host: link.host, port: link.port } });
  });

  function expectOnlyRabbitMqMissing(metrics: string): void {
    expect([upOf(metrics, 'postgresql'), upOf(metrics, 'rabbitmq')]).toEqual([1, 0]);
    expect(metrics).not.toContain('taskflow_dead_letters');
    expect(metrics).toContain('taskflow_outbox_pending_events ');
  }

  it('answers without the dead letters while it is off, and reads them again when it returns', async () => {
    await scrape(app);
    const { port } = link;
    link.close();

    expectOnlyRabbitMqMissing(await scrape(app));

    await link.reopen(port);
    await expect.poll(async () => upOf(await scrape(app), 'rabbitmq'), WAIT).toBe(1);
  });

  it('does not hang when it stops answering', async () => {
    await scrape(app);
    void link.silence();

    expectOnlyRabbitMqMissing(await scrape(app));
  });
});
