from pydantic import ValidationError


def validation_problems(error: ValidationError) -> list[str]:
    """Qué campo falla y por qué, sin el valor recibido: ahí puede ir un título o una clave."""
    details = error.errors(include_url=False, include_context=False, include_input=False)
    return [f"{'.'.join(str(step) for step in detail['loc']) or 'body'}: {detail['type']}" for detail in details]
