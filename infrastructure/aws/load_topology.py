"""
Carga en Amazon MQ la misma topología que usa Compose (infrastructure/rabbitmq/definitions.template.json), por la API
de administración del broker. Corre como tarea de ECS con la imagen del worker y solo usa la librería estándar.
"""

import base64
import hashlib
import logging
import os
import secrets
import sys
from http import HTTPStatus
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from urllib.parse import urlsplit

_PASSWORD_OF_HASH = {"API_HASH": "API_PASSWORD", "WORKER_HASH": "WORKER_PASSWORD", "OPERATOR_HASH": "OPERATOR_PASSWORD"}
_TIMEOUT_SECONDS = 30
logger = logging.getLogger("topology")


def password_hash(password: str, salt: bytes) -> str:
    """El formato de RabbitMQ, el mismo de generate-secrets.sh: base64(sal + sha256(sal + contraseña))."""
    return base64.b64encode(salt + hashlib.sha256(salt + password.encode()).digest()).decode()


def render(template: str) -> str:
    """A las definiciones solo van los hashes."""
    for placeholder, variable in _PASSWORD_OF_HASH.items():
        hashed = password_hash(os.environ[variable], secrets.token_bytes(4))
        template = template.replace("${" + placeholder + "}", hashed)
    return template


def upload(broker_url: str, definitions: str) -> int:
    """Devuelve el estado de la respuesta. Amazon MQ da una dirección https; el broker de la prueba, una http."""
    url = urlsplit(broker_url)
    connection_type = HTTPSConnection if url.scheme == "https" else HTTPConnection
    connection = connection_type(url.netloc, timeout=_TIMEOUT_SECONDS)
    credentials = f"{os.environ['ADMIN_USER']}:{os.environ['ADMIN_PASSWORD']}".encode()
    headers = {"Authorization": "Basic " + base64.b64encode(credentials).decode(), "Content-Type": "application/json"}
    try:
        connection.request("POST", "/api/definitions", body=definitions.encode(), headers=headers)
        return connection.getresponse().status
    finally:
        connection.close()


def main() -> int:
    log_format = '{"level":"%(levelname)s","service":"topology","message":"%(message)s"}'
    logging.basicConfig(level=logging.INFO, format=log_format)
    try:
        status = upload(os.environ["BROKER_URL"], render(os.environ["DEFINITIONS"]))
    except (OSError, HTTPException) as error:
        logger.error("could not reach the broker: %s", type(error).__name__)
        return 1
    if status >= HTTPStatus.MULTIPLE_CHOICES:
        logger.error("the broker rejected the definitions with status %s", status)
        return 1
    logger.info("topology loaded")
    return 0


if __name__ == "__main__":
    sys.exit(main())
