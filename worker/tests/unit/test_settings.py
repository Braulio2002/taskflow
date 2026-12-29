from pathlib import Path

import pytest

from taskflow_worker.infrastructure.settings import (
    InvalidSettingsError,
    load_database_settings,
    load_logging_settings,
    load_rabbitmq_settings,
    load_report_settings,
)

KEY = "k" * 32


@pytest.fixture
def environment(tmp_path: Path) -> dict[str, str]:
    (tmp_path / "postgres_password").write_text(f"{KEY}\n", encoding="utf-8")
    (tmp_path / "rabbitmq_password").write_text(f"{KEY}\n", encoding="utf-8")
    return {"SECRETS_DIRECTORY": str(tmp_path)}


def test_without_variables_it_points_to_the_compose_services(environment: dict[str, str]) -> None:
    database, rabbitmq = load_database_settings(environment), load_rabbitmq_settings(environment)

    assert (database.host, database.port, database.name, database.user) == (
        "postgres",
        5432,
        "taskflow_worker",
        "taskflow_worker",
    )
    assert (rabbitmq.host, rabbitmq.port, rabbitmq.vhost, rabbitmq.user) == (
        "rabbitmq",
        5672,
        "taskflow",
        "taskflow_worker",
    )


def test_the_key_comes_from_its_file_without_the_line_break(environment: dict[str, str]) -> None:
    assert load_database_settings(environment).password.get_secret_value() == KEY


def test_a_variable_changes_its_value(environment: dict[str, str]) -> None:
    rabbitmq = load_rabbitmq_settings(environment | {"RABBITMQ_USER": "taskflow_operator", "RABBITMQ_PORT": "5673"})

    assert (rabbitmq.user, rabbitmq.port) == ("taskflow_operator", 5673)


@pytest.mark.parametrize(
    ("variable", "value", "problem"),
    [
        ("DATABASE_HOST", "", "DATABASE_HOST: string_too_short"),
        ("DATABASE_PORT", "0", "DATABASE_PORT: greater_than_equal"),
        ("DATABASE_PORT", "65536", "DATABASE_PORT: less_than_equal"),
        ("DATABASE_PORT", "abc", "DATABASE_PORT: int_parsing"),
    ],
)
def test_an_invalid_variable_is_named(environment: dict[str, str], variable: str, value: str, problem: str) -> None:
    with pytest.raises(InvalidSettingsError) as failure:
        load_database_settings(environment | {variable: value})

    assert failure.value.problems == [problem]


def test_a_short_key_is_rejected_without_showing_it(environment: dict[str, str], tmp_path: Path) -> None:
    (tmp_path / "postgres_password").write_text("too-short", encoding="utf-8")

    with pytest.raises(InvalidSettingsError) as failure:
        load_database_settings(environment)

    assert failure.value.problems == ["postgres_password: too_short"]


def test_a_missing_key_is_named(tmp_path: Path) -> None:
    with pytest.raises(InvalidSettingsError) as failure:
        load_rabbitmq_settings({"SECRETS_DIRECTORY": str(tmp_path)})

    assert failure.value.problems == ["rabbitmq_password: FileNotFoundError"]


def test_a_key_that_is_not_text_is_named_without_showing_it(environment: dict[str, str], tmp_path: Path) -> None:
    (tmp_path / "postgres_password").write_bytes(b"\xff" * 32)

    with pytest.raises(InvalidSettingsError) as failure:
        load_database_settings(environment)

    # La excepción original lleva los bytes de la clave: no puede quedar en la cadena que se registra.
    assert failure.value.problems == ["postgres_password: UnicodeDecodeError"]
    assert failure.value.__suppress_context__


def test_the_settings_never_show_the_key(environment: dict[str, str]) -> None:
    assert KEY not in repr(load_database_settings(environment))


def test_an_unknown_level_is_rejected() -> None:
    with pytest.raises(InvalidSettingsError):
        load_logging_settings({"TASKFLOW_LOG_LEVEL": "verbose"})


def test_the_reports_go_to_the_configured_folder(tmp_path: Path) -> None:
    assert load_report_settings({"REPORTS_DIRECTORY": str(tmp_path)}).directory == str(tmp_path)


def test_a_folder_for_the_reports_that_does_not_exist_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(InvalidSettingsError) as failure:
        load_report_settings({"REPORTS_DIRECTORY": str(tmp_path / "missing")})

    assert failure.value.problems == ["REPORTS_DIRECTORY: not_writable"]
