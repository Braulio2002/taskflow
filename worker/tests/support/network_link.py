import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager


class NetworkLink:
    """El camino del worker hacia un servidor real, que una prueba puede cortar y volver a unir."""

    def __init__(self, target: tuple[str, int]) -> None:
        self._target = target
        self._server: asyncio.Server | None = None
        self._writers: set[asyncio.StreamWriter] = set()
        self._is_up = True
        self._is_silent = False
        self.port = 0

    async def open(self) -> None:
        self._server = await asyncio.start_server(self._accept, "127.0.0.1", 0)
        self.port = self._server.sockets[0].getsockname()[1]

    def cut(self) -> None:
        """Cierra las conexiones abiertas y rechaza las nuevas."""
        self._is_up = False
        for writer in list(self._writers):
            writer.transport.abort()

    def silence(self) -> None:
        """Las conexiones siguen abiertas, pero no pasa ningún dato: nadie recibe un aviso."""
        self._is_silent = True

    def restore(self) -> None:
        self._is_up, self._is_silent = True, False

    async def close(self) -> None:
        self.cut()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()

    async def _accept(self, near_reader: asyncio.StreamReader, near_writer: asyncio.StreamWriter) -> None:
        if not self._is_up:
            near_writer.transport.abort()
            return
        far_reader, far_writer = await asyncio.open_connection(*self._target)
        self._writers |= {near_writer, far_writer}
        try:
            async with asyncio.TaskGroup() as both_ways:
                both_ways.create_task(self._pump(near_reader, far_writer))
                both_ways.create_task(self._pump(far_reader, near_writer))
        finally:
            self._writers -= {near_writer, far_writer}
            near_writer.transport.abort()
            far_writer.transport.abort()

    async def _pump(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            while data := await reader.read(65_536):
                if not self._is_silent:
                    writer.write(data)
        except ConnectionError:
            # La cortó la prueba o el servidor: lo que importa es que el otro lado también se entere.
            return
        finally:
            # En silencio nadie se entera, tampoco de que el otro lado colgó.
            if not self._is_silent:
                writer.transport.abort()


@asynccontextmanager
async def network_link(host: str, port: int) -> AsyncIterator[NetworkLink]:
    link = NetworkLink((host, port))
    await link.open()
    try:
        yield link
    finally:
        await link.close()
