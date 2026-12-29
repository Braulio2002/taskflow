from datetime import UTC, datetime


def to_instant(moment: datetime) -> str:
    """En UTC, con milisegundos y `Z`: como las fechas del contrato y las de los registros de la API."""
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
