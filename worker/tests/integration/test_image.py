"""La imagen que se publica, con el usuario, los permisos y el apagado de verdad."""

import asyncio
import json
import time
from collections.abc import Iterator
from uuid import uuid7

import pytest
from testcontainers.core.container import DockerContainer

from support.containers import Services, build_image
from support.events import a_task, an_owner, request_event, task_event
from support.system import Copy, System, eventually

HARDENED = {"cap_drop": ["ALL"], "security_opt": ["no-new-privileges"]}


@pytest.fixture(scope="module")
def image() -> str:
    return build_image("image", "worker/Dockerfile", ".")


@pytest.fixture
def worker(image: str, services: Services) -> Iterator[DockerContainer]:
    # El volumen de los reportes y los límites, como en Compose.
    container = (
        in_the_network(image, services, "worker")
        .with_tmpfs_mount("/reports", "uid=10001,gid=2000,mode=2750")
        .with_kwargs(**HARDENED, mem_limit="256m", nano_cpus=500_000_000)
    )
    with container:
        yield container


def in_the_network(image: str, services: Services, account: str) -> DockerContainer:
    """Con los nombres de Compose, que son los que el worker usa si nadie le dice otra cosa."""
    return (
        DockerContainer(image)
        .with_env("RABBITMQ_USER", f"taskflow_{account}")
        .with_copy_into_container(services.keys["worker"].encode(), "/run/secrets/postgres_password", 0o444)
        .with_copy_into_container(services.keys[account].encode(), "/run/secrets/rabbitmq_password", 0o444)
        .with_network(services.network)
        .with_kwargs(**HARDENED)
    )


async def is_healthy(worker: DockerContainer) -> None:
    async def answers() -> bool:
        result = await asyncio.to_thread(worker.exec, ["python", "-m", "taskflow_worker.healthcheck"])
        return result.exit_code == 0

    await eventually(answers)


def lines_of(container: DockerContainer) -> list[dict[str, object]]:
    return [json.loads(line) for line in container.get_logs()[0].decode().splitlines()]


async def test_it_finishes_the_messages_in_its_hand_before_stopping(system: System, worker: DockerContainer) -> None:
    in_hand = 20
    await is_healthy(worker)
    owner_id = await system.someone_with_a_task()
    async with system.holding(owner_id):
        await system.queues.publish(*(task_event(owner_id, number, a_task("B")) for number in range(2, in_hand + 3)))
        await system.is_blocked()
        await system.has_waiting_events(1)
        await asyncio.to_thread(worker.get_wrapped_container().kill, "SIGTERM")

        async def is_stopping() -> bool:
            return "stopping" in [line["message"] for line in lines_of(worker)]

        await eventually(is_stopping)

    status = await asyncio.to_thread(worker.get_wrapped_container().wait, timeout=10)
    assert (status["StatusCode"], lines_of(worker)[-1]["message"]) == (0, "stopped")
    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, in_hand + 1), ["A", *["B"] * in_hand])
    await system.has_waiting_events(1)


async def test_fr_12_when_it_is_killed_the_other_worker_finishes_its_message(
    system: System, worker: DockerContainer
) -> None:
    await is_healthy(worker)
    owner_id = await system.someone_with_a_task()
    async with system.worker() as other:
        await other.starts_consuming()
        async with system.holding(owner_id):
            await system.queues.publish(task_event(owner_id, 2, a_task("B")), task_event(owner_id, 3, a_task("C")))
            await system.is_blocked()
            await asyncio.to_thread(worker.get_wrapped_container().kill, "SIGKILL")
        await system.reaches(owner_id, 3)

    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 3), ["A", "B", "C"])


async def test_its_logs_carry_the_correlation_id_of_each_event(system: System, worker: DockerContainer) -> None:
    good, malformed = (task_event(uuid7(), 1, a_task()) for _ in range(2))
    await system.queues.publish(good, malformed | {"schema": 2})
    await system.has_dead_letters()

    found = {line["message"]: line["correlationId"] for line in lines_of(worker) if "correlationId" in line}
    assert found == {
        "event applied": good["correlationId"],
        "malformed event: it goes to the dead letter queue": malformed["correlationId"],
    }


async def test_its_logs_never_show_a_title(system: System, worker: DockerContainer) -> None:
    owner_id, title = uuid7(), "Preparar la demo"
    await system.queues.publish(
        task_event(owner_id, 1, a_task(title)),
        task_event(owner_id, 2, a_task(title)) | {"schema": 2},
        task_event(owner_id, 3, a_task(f"{title}\u0000")),
    )
    await system.has_dead_letters(2)

    messages = {str(line["message"]) for line in lines_of(worker)}
    assert {"event applied", "malformed event: it goes to the dead letter queue"} <= messages
    assert title not in b"".join(worker.get_logs()).decode()


async def test_it_only_writes_in_the_temporary_folder(system: System, worker: DockerContainer) -> None:
    await is_healthy(worker)
    owner_id = await system.someone_with_a_task()
    await system.queues.publish(request_event(owner_id, 2, uuid7()))
    await system.next_answer()

    changed = {change["Path"] for change in worker.get_wrapped_container().diff()}
    # `/run/secrets` lo escribe la prueba, y `/reports` es un volumen. Lo demás tiene que caber en `/tmp`: el resto del
    # disco es de solo lectura.
    assert {path for path in changed if not path.startswith(("/reports", "/run", "/tmp"))} == set()  # noqa: S108 es del contenedor


async def test_fr_17_only_the_api_can_read_the_files_of_a_report(system: System, worker: DockerContainer) -> None:
    owner_id, report_id = await system.someone_with_a_task(), uuid7()
    await system.queues.publish(request_event(owner_id, 2, report_id))
    await system.next_answer()

    listing = worker.exec(["sh", "-c", "cd /reports && stat -c '%n %u:%g %a' *"]).output.decode()
    # La API entra por el grupo 2000, y solo para leer.
    assert listing.splitlines() == [f"{report_id}.{extension} 10001:2000 640" for extension in ("csv", "json")]


async def test_it_does_not_start_if_it_cannot_write_the_reports(image: str, services: Services) -> None:
    with in_the_network(image, services, "worker").with_tmpfs_mount("/reports", "uid=0,mode=755") as container:
        code = (await asyncio.to_thread(container.get_wrapped_container().wait, timeout=20))["StatusCode"]
        [line] = lines_of(container)

    assert (code, line["message"], line["problems"]) == (
        1,
        "invalid configuration",
        ["REPORTS_DIRECTORY: not_writable"],
    )


async def test_nfr_03_a_report_of_ten_thousand_tasks_takes_less_than_five_seconds(
    system: System, worker: DockerContainer
) -> None:
    await is_healthy(worker)
    owner_id = await system.someone_with_a_task()
    await system.add_tasks(owner_id, 10_000)
    asked_at = time.monotonic()
    await system.queues.publish(request_event(owner_id, 2, uuid7()))
    answer = await system.next_answer()
    seconds = time.monotonic() - asked_at

    assert (answer["type"], seconds < 5) == ("report.generated", True)
    assert "RabbitMQ is not available" not in [line["message"] for line in lines_of(worker)]


async def test_when_it_is_killed_after_answering_the_other_worker_repeats_the_same_answer(
    system: System, worker: DockerContainer
) -> None:
    await is_healthy(worker)
    owner_id = await system.someone_with_a_task()
    async with system.worker() as other:
        await other.starts_consuming()
        async with system.holding_the_number():
            await system.queues.publish(request_event(owner_id, 2, uuid7()))
            first = await system.next_answer()
            await asyncio.to_thread(worker.get_wrapped_container().kill, "SIGKILL")
        repeated = await system.next_answer()
        await system.reaches(owner_id, 2)

    assert (repeated["id"], repeated["causationId"]) == (first["id"], first["causationId"])


async def test_the_operator_lists_the_dead_letters(system: System, image: str, worker: DockerContainer) -> None:
    owner_id = uuid7()
    await system.queues.publish(task_event(owner_id, 7, a_task()) | {"schema": 2})
    await is_healthy(worker)
    await system.has_dead_letters()

    tool = in_the_network(image, system.services, "operator").with_command("python -m taskflow_worker.dead_letters")
    with tool:
        status = tool.get_wrapped_container().wait(timeout=20)
        lines = lines_of(tool)

    shown = [(line["message"], line["queue"], line.get("count"), line.get("ownerId")) for line in lines]
    assert (status["StatusCode"], shown) == (
        0,
        [
            ("dead letters in the queue", "worker.events.dead", 1, None),
            ("dead letter", "worker.events.dead", None, str(owner_id)),
            ("dead letters in the queue", "api.results.dead", 0, None),
        ],
    )
