import base64
import hashlib
import json
import secrets
import subprocess
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import asyncpg
from pydantic import SecretStr
from testcontainers.core.container import DockerContainer
from testcontainers.core.network import Network
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from taskflow_worker.infrastructure.settings import DatabaseSettings, RabbitMqSettings

REPOSITORY = Path(__file__).parents[3]
RABBITMQ_ACCOUNTS = ("api", "worker", "operator", "tests")


@dataclass(frozen=True, slots=True)
class Services:
    """PostgreSQL y RabbitMQ de verdad, con las imágenes, los roles, las migraciones y los permisos del sistema."""

    network: Network
    postgres: DockerContainer
    rabbitmq: DockerContainer
    keys: dict[str, str]

    def database_for(self, account: str) -> DatabaseSettings:
        return DatabaseSettings.model_construct(
            host=self.postgres.get_container_host_ip(),
            port=self.postgres.get_exposed_port(5432),
            name="taskflow_worker",
            user=f"taskflow_{account}",
            password=SecretStr(self.keys[account]),
        )

    def rabbitmq_for(self, account: str) -> RabbitMqSettings:
        return RabbitMqSettings.model_construct(
            host=self.rabbitmq.get_container_host_ip(),
            port=self.rabbitmq.get_exposed_port(5672),
            vhost="taskflow",
            user=account if account == "tests" else f"taskflow_{account}",
            password=SecretStr(self.keys[account]),
        )


def build_image(name: str, dockerfile: str, context: str) -> str:
    """Con el comando de Docker, porque la librería usa el constructor antiguo, que no conoce `COPY --chmod`."""
    tag = f"taskflow-worker-tests-{name}"
    command = ["docker", "build", "--quiet", "--tag", tag, "--file", str(REPOSITORY / dockerfile)]
    subprocess.run([*command, str(REPOSITORY / context)], check=True, capture_output=True)  # noqa: S603 sin datos de fuera
    return tag


@contextmanager
def running_services() -> Iterator[Services]:
    keys = {account: secrets.token_hex(16) for account in ("migrations", *RABBITMQ_ACCOUNTS)}
    with Network() as network, _postgres(network, keys) as postgres, _rabbitmq(network, keys) as rabbitmq:
        # Se espera a los dos cuando ya arrancaron ambos, para que preparen sus datos a la vez.
        # PostgreSQL avisa dos veces: en stdout el servidor provisional que prepara la base, y en stderr el definitivo.
        ready = LogMessageWaitStrategy("database system is ready to accept connections", predicate_streams_and=True)
        ready.wait_until_ready(postgres)
        LogMessageWaitStrategy(r"completed with \d+ plugins").wait_until_ready(rabbitmq)
        result = postgres.exec(["psql", "-U", "postgres", "-q", "-v", "ON_ERROR_STOP=1", "-f", "/run/roles.sql"])
        assert result.exit_code == 0, result.output
        yield Services(network, postgres, rabbitmq, keys)


async def connect(settings: DatabaseSettings) -> asyncpg.Connection:
    key = settings.password.get_secret_value()
    return await asyncpg.connect(
        host=settings.host, port=settings.port, database=settings.name, user=settings.user, password=key
    )


async def migrate(settings: DatabaseSettings) -> None:
    connection = await connect(settings)
    for migration in sorted((REPOSITORY / "database/worker/migrations").glob("*.sql")):
        up, _, _ = migration.read_text(encoding="utf-8").partition("-- migrate:down")
        await connection.execute(up)
    await connection.close()


def _postgres(network: Network, keys: dict[str, str]) -> DockerContainer:
    container = (
        DockerContainer(build_image("postgres", "infrastructure/postgres/Dockerfile", "infrastructure/postgres"))
        .with_env("POSTGRES_PASSWORD", secrets.token_hex(16))
        .with_command(["postgres", "-c", "shared_preload_libraries=pg_stat_statements", "-c", "fsync=off"])
        .with_tmpfs_mount("/var/lib/postgresql")
        .with_copy_into_container(REPOSITORY / "infrastructure/postgres/roles.sql", "/run/roles.sql", 0o444)
        .with_network(network)
        .with_network_aliases("postgres")
        .with_exposed_ports(5432)
    )
    for role in ("migrations", "api", "worker"):
        container.with_copy_into_container(keys[role].encode(), f"/run/secrets/postgres_{role}", 0o444)
    return container


def _rabbitmq(network: Network, keys: dict[str, str]) -> DockerContainer:
    return (
        DockerContainer(build_image("rabbitmq", "infrastructure/rabbitmq/Dockerfile", "infrastructure/rabbitmq"))
        .with_env("RABBITMQ_NODENAME", "rabbit@localhost")
        .with_env("RABBITMQ_SERVER_ADDITIONAL_ERL_ARGS", "+S 2:2")
        .with_tmpfs_mount("/var/lib/rabbitmq")
        .with_copy_into_container(_definitions(keys), "/run/secrets/definitions.json", 0o444)
        .with_network(network)
        .with_network_aliases("rabbitmq")
        .with_exposed_ports(5672)
    )


def _definitions(keys: dict[str, str]) -> bytes:
    """Las colas, políticas y permisos del sistema real, y una cuenta más que puede vaciar las colas entre pruebas."""
    text = (REPOSITORY / "infrastructure/rabbitmq/definitions.template.json").read_text(encoding="utf-8")
    for account in ("api", "worker", "operator"):
        text = text.replace(f"${{{account.upper()}_HASH}}", _hash_of(keys[account]))
    definitions = json.loads(text)
    definitions["users"].append(
        {
            "name": "tests",
            "password_hash": _hash_of(keys["tests"]),
            "hashing_algorithm": "rabbit_password_hashing_sha256",
            "tags": [],
        }
    )
    definitions["permissions"].append(
        {"user": "tests", "vhost": "taskflow", "configure": ".*", "write": ".*", "read": ".*"}
    )
    return json.dumps(definitions).encode()


def _hash_of(key: str) -> str:
    """base64(sal + sha256(sal + clave)), igual que en infrastructure/tools/generate-secrets.sh."""
    salt = secrets.token_bytes(4)
    return base64.b64encode(salt + hashlib.sha256(salt + key.encode()).digest()).decode()
