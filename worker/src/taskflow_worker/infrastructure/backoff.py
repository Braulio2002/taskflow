import logging
import random

_FIRST_DELAY_SECONDS = 0.2
_MAX_DELAY_SECONDS = 5.0
_DOUBLINGS_TO_REACH_MAX = 5
# Con la espera ya en su tope, más o menos un registro por minuto mientras algo siga caído.
_FAILURES_PER_REPORT = 12


class Backoff:
    """Cuánto esperar entre intentos, el doble cada vez y con un tope, y cuánta atención pide cada fallo."""

    def __init__(self) -> None:
        self.failures = 0

    @property
    def level(self) -> int:
        """El primer fallo avisa. Si la caída se alarga, no se va a arreglar sola y alguien tiene que mirarla."""
        match divmod(self.failures, _FAILURES_PER_REPORT):
            case 0, 0:
                return logging.WARNING
            case _, 0:
                return logging.ERROR
            case _:
                return logging.DEBUG

    def next(self) -> float:
        """La mitad de la espera es al azar, para que varios workers no vuelvan todos en el mismo instante."""
        # Se limita el exponente y no solo el resultado: en una caída de horas, la potencia ya no cabe en un float.
        doublings = min(self.failures, _DOUBLINGS_TO_REACH_MAX)
        delay = min(_FIRST_DELAY_SECONDS * 2**doublings, _MAX_DELAY_SECONDS)
        self.failures += 1
        return random.uniform(delay / 2, delay)  # noqa: S311 reparte las esperas, no protege nada

    def reset(self) -> None:
        self.failures = 0
