import asyncpg


def failure_reason(error: BaseException) -> str:
    """
    El tipo de cada error de la cadena y su código, nunca su texto: PostgreSQL y Pydantic escriben ahí los valores que
    rechazan, y un título no puede llegar a un registro.
    """
    chain: list[BaseException] = []
    cause: BaseException | None = error
    # Una librería puede dejar una cadena que vuelve sobre sí misma, y escribir un registro no puede colgar al worker.
    while cause is not None and cause not in chain:
        chain.append(cause)
        cause = cause.__cause__ or (None if cause.__suppress_context__ else cause.__context__)
    return " from ".join(" ".join(filter(None, [type(link).__name__, _code(link)])) for link in chain)


def _code(error: BaseException) -> str:
    match error:
        case asyncpg.PostgresError():
            return " ".join(filter(None, [error.sqlstate, error.constraint_name]))
        case OSError(errno=int(number)):
            return str(number)
        case _:
            return ""
