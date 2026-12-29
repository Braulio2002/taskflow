import logging
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

logger = logging.getLogger(__name__)


def find_time_zone(name: str) -> ZoneInfo:
    """La API ya la validó, pero con otra base de zonas horarias: puede conocer una que aquí falte."""
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError, ValueError:
        # Con ValueError rechaza lo que no puede ser un nombre, como una ruta.
        logger.warning("unknown time zone: the report uses UTC", extra={"timeZone": name})
        return ZoneInfo("UTC")
