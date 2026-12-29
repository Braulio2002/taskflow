"""Lo ejecuta Docker cada pocos segundos: sale con 0 si el worker avanza y con 1 si no."""

import sys

from taskflow_worker.infrastructure.heartbeat import Heartbeat


def main() -> int:
    return 0 if Heartbeat().is_recent() else 1


if __name__ == "__main__":
    sys.exit(main())
