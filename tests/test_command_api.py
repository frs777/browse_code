import pytest
from fastapi.testclient import TestClient

from browse_code import server
from browse_code.command_manager import CommandManager


@pytest.fixture
def client(monkeypatch):
    manager = CommandManager()
    monkeypatch.setattr(server, "COMMAND_MANAGER", manager)
    with TestClient(server.app) as test_client:
        yield test_client, manager


def test_create_command_requires_server_key(client):
    test_client, _ = client

    response = test_client.post(
        "/api/v1/commands",
        json={"prompt": "Summarize this page"},
    )

    assert response.status_code == 401


def test_create_and_read_command(client):
    test_client, _ = client

    created = test_client.post(
        "/api/v1/commands",
        headers={"X-Server-Key": server.SERVER_AUTH_KEY},
        json={"prompt": "Summarize this page"},
    )

    assert created.status_code == 202
    payload = created.json()
    assert payload["status"] == "queued"
    assert payload["id"]

    read = test_client.get(
        f"/api/v1/commands/{payload['id']}",
        headers={"X-Server-Key": server.SERVER_AUTH_KEY},
    )

    assert read.status_code == 200
    assert read.json()["prompt"] == "Summarize this page"


def test_create_command_is_idempotent_for_same_client_request_id(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    body = {"prompt": "same request", "client_request_id": "client-123"}

    first = test_client.post("/api/v1/commands", headers=headers, json=body)
    second = test_client.post("/api/v1/commands", headers=headers, json=body)

    assert first.status_code == 202
    assert second.status_code == 202
    assert second.json()["id"] == first.json()["id"]


def test_reusing_client_request_id_with_different_prompt_conflicts(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}

    first = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "first", "client_request_id": "client-456"},
    )
    second = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "different", "client_request_id": "client-456"},
    )

    assert first.status_code == 202
    assert second.status_code == 409


def test_cancel_queued_command(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    created = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "cancel me"},
    )
    task_id = created.json()["id"]

    cancelled = test_client.post(
        f"/api/v1/commands/{task_id}/cancel",
        headers=headers,
    )

    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"


def test_missing_command_returns_404(client):
    test_client, _ = client

    response = test_client.get(
        "/api/v1/commands/missing",
        headers={"X-Server-Key": server.SERVER_AUTH_KEY},
    )

    assert response.status_code == 404


def test_websocket_dispatches_only_one_command_at_a_time(client):
    import time

    test_client, _ = client
    token = "websocket-serial-test-session"
    server.ACTIVE_SESSION_TOKENS.add(token)
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}

    try:
        with test_client.websocket_connect("/extension/ws") as websocket:
            websocket.send_json({
                "type": "extension.hello",
                "protocol_version": 1,
                "session_token": token,
                "platform": "Gemini",
                "tab_id": "serial-test-tab",
            })
            assert websocket.receive_json()["type"] == "extension.ready"

            first = test_client.post("/api/v1/commands", headers=headers, json={"prompt": "first"})
            second = test_client.post("/api/v1/commands", headers=headers, json={"prompt": "second"})
            first_id = first.json()["id"]
            second_id = second.json()["id"]

            dispatched = websocket.receive_json()
            assert dispatched["command"]["id"] == first_id
            time.sleep(0.25)
            second_state = test_client.get(
                f"/api/v1/commands/{second_id}",
                headers=headers,
            )
            assert second_state.json()["status"] == "queued"

            websocket.send_json({"type": "event.command_accepted", "command_id": first_id})
            websocket.send_json({
                "type": "event.generation_completed",
                "command_id": first_id,
                "text": "first complete",
                "artifacts": [],
            })

            next_command = websocket.receive_json()
            assert next_command["command"]["id"] == second_id
    finally:
        server.ACTIVE_SESSION_TOKENS.discard(token)


def test_websocket_dispatches_command_and_records_completion(client):
    test_client, _ = client
    token = "websocket-test-session"
    server.ACTIVE_SESSION_TOKENS.add(token)
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}

    try:
        with test_client.websocket_connect("/extension/ws") as websocket:
            websocket.send_json({
                "type": "extension.hello",
                "protocol_version": 1,
                "session_token": token,
                "platform": "Gemini",
                "tab_id": "test-tab",
            })
            assert websocket.receive_json()["type"] == "extension.ready"

            created = test_client.post(
                "/api/v1/commands",
                headers=headers,
                json={"prompt": "Return the word READY"},
            )
            assert created.status_code == 202
            task_id = created.json()["id"]

            message = websocket.receive_json()
            assert message["type"] == "command.send"
            assert message["command"]["id"] == task_id
            assert message["command"]["prompt"] == "Return the word READY"

            websocket.send_json({"type": "event.command_accepted", "command_id": task_id})
            websocket.send_json({"type": "event.generation_started", "command_id": task_id})
            websocket.send_json({
                "type": "event.generation_completed",
                "command_id": task_id,
                "text": "READY",
                "artifacts": [],
            })

            completed = test_client.get(
                f"/api/v1/commands/{task_id}",
                headers=headers,
            )
            assert completed.status_code == 200
            assert completed.json()["status"] == "completed"
            assert completed.json()["result"]["text"] == "READY"
    finally:
        server.ACTIVE_SESSION_TOKENS.discard(token)
