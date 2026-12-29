import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

_DAY_SECONDS = 24 * 60 * 60

logger = logging.getLogger(__name__)


@asynccontextmanager
async def cleaning_every_day(
    clean: Callable[[], Awaitable[int]], disconnect: Callable[[], None]
) -> AsyncIterator[None]:
    """
    Limpia al entrar y cada 24 horas, al lado de lo que se haga dentro. No depende de tener el turno de la cola: un
    worker en espera también limpia, y dos a la vez no se estorban.
    """
    cleaning = asyncio.create_task(_clean_every_day(clean, disconnect))
    try:
        yield
    finally:
        cleaning.cancel()
        await asyncio.wait({cleaning})


async def _clean_every_day(clean: Callable[[], Awaitable[int]], disconnect: Callable[[], None]) -> None:
    while True:
        try:
            logger.info("old reports deleted", extra={"files": await clean()})
        except Exception:
            # Falle lo que falle, los eventos y los reportes nuevos siguen. Mañana lo intenta de nuevo.
            logger.exception("could not delete the old reports")
        finally:
            # Hasta mañana, la conexión solo ocuparía uno de los pocos lugares que la base le da al worker.
            disconnect()
        await asyncio.sleep(_DAY_SECONDS)
