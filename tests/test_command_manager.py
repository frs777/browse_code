import asyncio

import pytest

from browse_code.command_manager import CommandManager


@pytest.mark.asyncio
async def test_submit_creates_queued_command_and_dispatch_marks_it_dispatched():
    manager = CommandManager()
    task = await manager.submit(prompt="Summarize this page")

    assert task["status"] == "queued"
    assert task["prompt"] == "Summarize this page"

    dispatched = await manager.next_command()
    assert dispatched["id"] == task["id"]
    assert dispatched["status"] == "dispatched"


@pytest.mark.asyncio
async def test_command_lifecycle_returns_result_and_artifacts():
    manager = CommandManager()
    task = await manager.submit(prompt="Generate a diagram")
    await manager.next_command()

    await manager.mark_accepted(task["id"])
    await manager.mark_generating(task["id"])
    completed = await manager.complete(
        task["id"],
        text="Generated",
        artifacts=[{"artifact_id": "artifact-1", "mime_type": "image/png"}],
    )

    assert completed["status"] == "completed"
    assert completed["result"]["text"] == "Generated"
    assert completed["artifacts"][0]["artifact_id"] == "artifact-1"


@pytest.mark.asyncio
async def test_queued_command_can_be_cancelled_and_is_not_dispatched():
    manager = CommandManager()
    task = await manager.submit(prompt="Do not send")
    cancelled = await manager.cancel(task["id"])

    assert cancelled["status"] == "cancelled"
    assert await manager.next_command() is None


@pytest.mark.asyncio
async def test_unknown_command_returns_none():
    manager = CommandManager()
    assert await manager.get("missing") is None


@pytest.mark.asyncio
async def test_completion_preserves_artifacts_uploaded_before_final_response():
    manager = CommandManager()
    task = await manager.submit(prompt="Generate an image")
    await manager.next_command()
    await manager.add_artifact(
        task["id"],
        {"artifact_id": "image-1", "mime_type": "image/png"},
    )

    completed = await manager.complete(task["id"], text="Done", artifacts=[])

    assert completed["status"] == "completed"
    assert completed["artifacts"] == [
        {"artifact_id": "image-1", "mime_type": "image/png"}
    ]


@pytest.mark.asyncio
async def test_queue_limit_rejects_new_commands_without_dropping_existing():
    manager = CommandManager(max_queue=1)
    first = await manager.submit(prompt="first")

    with pytest.raises(ValueError, match="QUEUE_FULL"):
        await manager.submit(prompt="second")

    assert (await manager.get(first["id"]))["status"] == "queued"
