import os
from collections.abc import Mapping
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError

from taskflow_worker.infrastructure.validation_problems import validation_problems

type LogLevel = Literal["debug", "info", "warn", "error"]
type _Text = Annotated[str, Field(min_length=1)]
type _Port = Annotated[int, Field(ge=1, le=65_535)]
type _Secret = Annotated[SecretStr, Field(min_length=32)]


class InvalidSettingsError(Exception):
    def __init__(self, problems: list[str]) -> None:
        super().__init__(", ".join(problems))
        self.problems = problems


class LoggingSettings(BaseModel):
    model_config = ConfigDict(frozen=True)

    level: LogLevel = Field(default="info", validation_alias="TASKFLOW_LOG_LEVEL")


class DatabaseSettings(BaseModel):
    model_config = ConfigDict(frozen=True)

    host: _Text = Field(default="postgres", validation_alias="DATABASE_HOST")
    port: _Port = Field(default=5432, validation_alias="DATABASE_PORT")
    name: _Text = Field(default="taskflow_worker", validation_alias="DATABASE_NAME")
    user: _Text = Field(default="taskflow_worker", validation_alias="DATABASE_USER")
    password: _Secret = Field(validation_alias="postgres_password")


class RabbitMqSettings(BaseModel):
    model_config = ConfigDict(frozen=True)

    host: _Text = Field(default="rabbitmq", validation_alias="RABBITMQ_HOST")
    port: _Port = Field(default=5672, validation_alias="RABBITMQ_PORT")
    vhost: _Text = Field(default="taskflow", validation_alias="RABBITMQ_VHOST")
    user: _Text = Field(default="taskflow_worker", validation_alias="RABBITMQ_USER")
    password: _Secret = Field(validation_alias="rabbitmq_password")


class ReportSettings(BaseModel):
    model_config = ConfigDict(frozen=True)

    directory: _Text = Field(default="/reports", validation_alias="REPORTS_DIRECTORY")


def load_logging_settings(environment: Mapping[str, str]) -> LoggingSettings:
    return _load(LoggingSettings, environment)


def load_database_settings(environment: Mapping[str, str]) -> DatabaseSettings:
    return _load(DatabaseSettings, _with_secret(environment, "postgres_password"))


def load_rabbitmq_settings(environment: Mapping[str, str]) -> RabbitMqSettings:
    return _load(RabbitMqSettings, _with_secret(environment, "rabbitmq_password"))


def load_report_settings(environment: Mapping[str, str]) -> ReportSettings:
    settings = _load(ReportSettings, environment)
    # Con un volumen mal montado, el worker parecería sano y ningún reporte saldría bien.
    if not os.access(settings.directory, os.R_OK | os.W_OK | os.X_OK):
        raise InvalidSettingsError(["REPORTS_DIRECTORY: not_writable"])
    return settings


def _load[Settings: BaseModel](model: type[Settings], values: Mapping[str, str]) -> Settings:
    try:
        return model.model_validate(values)
    except ValidationError as error:
        raise InvalidSettingsError(validation_problems(error)) from None


def _with_secret(environment: Mapping[str, str], name: str) -> Mapping[str, str]:
    path = Path(environment.get("SECRETS_DIRECTORY", "/run/secrets")) / name
    try:
        secret = path.read_text(encoding="utf-8").strip()
    except (OSError, UnicodeDecodeError) as error:
        # Sin la excepción original: la de decodificar lleva dentro los bytes de la clave.
        raise InvalidSettingsError([f"{name}: {type(error).__name__}"]) from None
    return {**environment, name: secret}
