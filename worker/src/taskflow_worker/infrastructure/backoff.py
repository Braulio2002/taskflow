import random

_FIRST_DELAY_SECONDS = 0.2
_MAX_DELAY_SECONDS = 5.0
_DOUBLINGS_TO_REACH_MAX = 5


class Backoff:
    """Cuánto esperar entre intentos: el doble cada vez, con un tope."""

    def __init__(self) -> None:
        self.failures = 0

    def next(self) -> float:
        """La mitad de la espera es al azar, para que varios workers no vuelvan todos en el mismo instante."""
        # Se limita el exponente y no solo el resultado: en una caída de horas, la potencia ya no cabe en un float.
        doublings = min(self.failures, _DOUBLINGS_TO_REACH_MAX)
        delay = min(_FIRST_DELAY_SECONDS * 2**doublings, _MAX_DELAY_SECONDS)
        self.failures += 1
        return random.uniform(delay / 2, delay)  # noqa: S311 reparte las esperas, no protege nada

    def reset(self) -> None:
        self.failures = 0
