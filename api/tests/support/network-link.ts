import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';

const LOCALHOST = '127.0.0.1';

/** El camino hacia PostgreSQL o RabbitMQ, que se puede cortar en silencio: nadie recibe un aviso, solo dejan de llegar datos. */
export class NetworkLink {
  readonly host = LOCALHOST;
  readonly #server: Server;
  readonly #sockets = new Set<Socket>();

  private constructor(server: Server) {
    this.#server = server;
  }

  static async open(target: { readonly host: string; readonly port: number }): Promise<NetworkLink> {
    const server = createServer();
    const link = new NetworkLink(server);
    server.on('connection', (near) => {
      const far = connect(target);
      link.#join(near, far);
      link.#join(far, near);
    });
    server.listen(0, LOCALHOST);
    await once(server, 'listening');
    return link;
  }

  get port(): number {
    return (this.#server.address() as AddressInfo).port;
  }

  /**
   * Las conexiones que ya estaban abiertas se quedan mudas. Las nuevas sí funcionan.
   * Termina cuando llega la primera consulta que se va a quedar sin respuesta.
   */
  async silence(): Promise<void> {
    await Promise.race([...this.#sockets].map(async (socket) => once(socket.unpipe().resume(), 'data')));
  }

  /** Corta las conexiones y rechaza las nuevas, como un servidor que se apagó. */
  close(): void {
    for (const socket of this.#sockets) socket.destroy();
    this.#server.close();
  }

  /** Vuelve a atender en el mismo puerto. */
  async reopen(port: number): Promise<void> {
    this.#server.listen(port, LOCALHOST);
    await once(this.#server, 'listening');
  }

  #join(from: Socket, to: Socket): void {
    this.#sockets.add(from);
    from.pipe(to);
    from.on('close', () => {
      this.#sockets.delete(from);
      to.destroy();
    });
    from.on('error', () => {
      from.destroy();
    });
  }
}
