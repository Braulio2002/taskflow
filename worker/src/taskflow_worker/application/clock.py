from collections.abc import Callable
from datetime import datetime

type Clock = Callable[[], datetime]
"""La hora actual, con su zona. Se recibe de afuera para que las pruebas la decidan."""
