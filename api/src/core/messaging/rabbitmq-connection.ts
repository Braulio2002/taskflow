import { connect, type Channel, type ChannelModel } from 'amqplib';
import type { RabbitMqConfig } from '../config/config.ts';
import { pause } from '../time/backoff.ts';

const CONNECT_TIMEOUT_MS = 5000;
const CLOSE_TIMEOUT_MS = 1000;
// Sin latidos, una red cortada en silencio no se nota nunca.
const HEARTBEAT_SECONDS = 10;

/** Publicar y recibir van por conexiones separadas: si RabbitMQ frena a quien publica, se sigue recibiendo. */
export async function openConnection(
  { host, port, vhost, user, password }: RabbitMqConfig,
  purpose: 'publisher' | 'consumer' | 'metrics',
): Promise<ChannelModel> {
  const connection = await connect(
    { hostname: host, port, vhost, username: user, password, heartbeat: HEARTBEAT_SECONDS },
    // Después de cada tanda se espera su confirmación: retener el último paquete para juntarlo solo agrega demora.
    { timeout: CONNECT_TIMEOUT_MS, noDelay: true, clientProperties: { connection_name: `taskflow-api ${purpose}` } },
  );
  // Sin quien escuche este evento, Node termina el proceso.
  connection.on('error', ignoreRepeatedFailure);
  return connection;
}

/** `Channel closed` no dice nada: el motivo de RabbitMQ, como una cola que falta, solo llega en este evento. */
export function rememberCloseReason(channel: Channel): () => Error | undefined {
  let reason: Error | undefined;
  channel.on('error', (error: Error) => {
    reason = error;
  });
  return () => reason;
}

export function ignoreRepeatedFailure(): void {
  // A quien está usando la conexión, o la use después, también le falla. Ahí se registra y se reintenta.
}

/** Cerrar bien le ahorra trabajo a RabbitMQ, pero no se espera a uno que ya no contesta. */
export async function closeConnection(connection: ChannelModel, channel?: Channel): Promise<void> {
  const timeout = new AbortController();
  const closed = closeInOrder(connection, channel).catch(ignoreRepeatedFailure);
  await Promise.race([closed, pause(CLOSE_TIMEOUT_MS, timeout.signal)]);
  timeout.abort();
}

/**
 * El canal va primero: amqplib no ordena lo que envía por canales distintos, y el cierre de la conexión podría
 * adelantarse a la última confirmación. RabbitMQ entregaría otra vez un mensaje que ya se atendió.
 */
async function closeInOrder(connection: ChannelModel, channel?: Channel): Promise<void> {
  try {
    await channel?.close();
  } finally {
    await connection.close();
  }
}
