"""La imagen que se publica, con el usuario, los permisos y el apagado de verdad."""

import asyncio
import json
from collections.abc import Iterator
from uuid import uuid7

import pytest
from testcontainers.core.container import DockerContainer

from support.containers import Services, build_image
from support.events import a_task, an_owner, task_event
from support.system import Copy, System, eventually


@pytest.fixture(scope="module")
def image() -> str:
    return build_image("image", "worker/Dockerfile", ".")


@pytest.fixture
def worker(image: str, services: Services) -> Iterator[DockerContainer]:
    with in_the_network(image, services, "worker") as container:
        yield container


def in_the_network(image: str, services: Services, account: str) -> DockerContainer:
    """Con los nombres de Compose, que son los que el worker usa si nadie le dice otra cosa."""
    return (
        DockerContainer(image)
        .with_env("RABBITMQ_USER", f"taskflow_{account}")
        .with_copy_into_container(services.keys["worker"].encode(), "/run/secrets/postgres_password", 0o444)
        .with_copy_into_container(services.keys[account].encode(), "/run/secrets/rabbitmq_password", 0o444)
        .with_network(services.network)
        .with_kwargs(cap_drop=["ALL"], security_opt=["no-new-privileges"])
    )


async def is_healthy(worker: DockerContainer) -> None:
    async def answers() -> bool:
        result = await asyncio.to_thread(worker.exec, ["python", "-m", "taskflow_worker.healthcheck"])
        return result.exit_code == 0

    await eventually(answers)


def lines_of(container: DockerContainer) -> list[dict[str, object]]:
    return [json.loads(line) for line in container.get_logs()[0].decode().splitlines()]


async def test_it_finishes_the_message_in_its_hand_before_stopping(system: System, worker: DockerContainer) -> None:
    await is_healthy(worker)
    owner_id = await system.someone_with_a_task()
    async with system.holding(owner_id):
        await system.queues.publish(task_event(owner_id, 2, a_task("B")), task_event(owner_id, 3, a_task("C")))
        await system.is_blocked()
        await asyncio.to_thread(worker.get_wrapped_container().kill, "SIGTERM")

        async def is_stopping() -> bool:
            return "stopping" in [line["message"] for line in lines_of(worker)]

        await eventually(is_stopping)

    status = await asyncio.to_thread(worker.get_wrapped_container().wait, timeout=10)
    assert (status["StatusCode"], lines_of(worker)[-1]["message"]) == (0, "stopped")
    assert await system.copy_of(owner_id) == Copy(an_owner(owner_id, 2), ["A", "B"])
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
    await system.someone_with_a_task()

    changed = {change["Path"] for change in worker.get_wrapped_container().diff()}
    # `/run/secrets` lo escribe la prueba. Lo demás tiene que caber en `/tmp`: el resto del disco es de solo lectura.
    assert {path for path in changed if not path.startswith(("/run", "/tmp"))} == set()  # noqa: S108 es del contenedor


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
