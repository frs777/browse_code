import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from browse_code import server
from browse_code.command_manager import CommandManager
from browse_code.upload_store import UploadStore


def test_openapi_identifies_bcs_server():
    assert server.app.title == "BCS — Browse Code Server"


@pytest.fixture
def client(monkeypatch, tmp_path):
    manager = CommandManager()
    upload_store = UploadStore(tmp_path / "uploads", max_file_size=1024)
    monkeypatch.setattr(server, "COMMAND_MANAGER", manager)
    monkeypatch.setattr(server, "UPLOAD_STORE", upload_store)
    with TestClient(server.app) as test_client:
        yield test_client, manager


def post_upload(test_client, headers, filename, content, mime_type):
    from urllib.parse import quote

    return test_client.post(
        "/api/v1/uploads",
        headers={
            **headers,
            "X-File-Name": quote(filename, safe=""),
            "Content-Type": mime_type,
        },
        content=content,
    )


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
        with test_client.websocket_connect("/extension/ws", headers={"Origin": "https://gemini.google.com"}) as websocket:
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
        with test_client.websocket_connect("/extension/ws", headers={"Origin": "https://gemini.google.com"}) as websocket:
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


def test_upload_requires_server_key(client):
    test_client, _ = client
    response = post_upload(test_client, {}, "notes.txt", b"hello", "text/plain")
    assert response.status_code == 401


def test_upload_and_download_require_server_and_session_auth(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    uploaded = post_upload(test_client, headers, "notes.txt", b"hello", "text/plain")

    assert uploaded.status_code == 201
    metadata = uploaded.json()
    assert metadata["name"] == "notes.txt"
    assert metadata["mime_type"] == "text/plain"
    assert metadata["size"] == 5
    assert "path" not in metadata

    denied = test_client.get(
        f"/api/v1/uploads/{metadata['upload_id']}/content",
        headers=headers,
    )
    assert denied.status_code == 401

    token = "upload-download-session"
    server.ACTIVE_SESSION_TOKENS.add(token)
    try:
        downloaded = test_client.get(
            f"/api/v1/uploads/{metadata['upload_id']}/content",
            headers={**headers, "X-Session-Token": token},
        )
        assert downloaded.status_code == 200
        assert downloaded.content == b"hello"
        assert "notes.txt" in downloaded.headers["content-disposition"]
    finally:
        server.ACTIVE_SESSION_TOKENS.discard(token)


def test_create_command_resolves_upload_ids_to_safe_metadata(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    uploaded = post_upload(test_client, headers, "brief.txt", b"content", "text/plain")
    upload_id = uploaded.json()["upload_id"]

    created = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "Summarize this attachment", "attachments": [upload_id]},
    )

    assert created.status_code == 202
    attachment = created.json()["attachments"][0]
    assert attachment["upload_id"] == upload_id
    assert attachment["name"] == "brief.txt"
    assert "path" not in attachment


def test_create_command_rejects_unknown_upload_id(client):
    test_client, _ = client
    response = test_client.post(
        "/api/v1/commands",
        headers={"X-Server-Key": server.SERVER_AUTH_KEY},
        json={"prompt": "Use missing upload", "attachments": ["missing-id"]},
    )
    assert response.status_code == 404


def test_create_command_rejects_duplicate_upload_ids(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    uploaded = post_upload(test_client, headers, "brief.txt", b"content", "text/plain")
    upload_id = uploaded.json()["upload_id"]

    response = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "Use file once", "attachments": [upload_id, upload_id]},
    )
    assert response.status_code == 400


def test_upload_rejects_unsupported_and_mismatched_files(client):
    test_client, _ = client
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}

    unsupported = post_upload(test_client, headers, "payload.exe", b"MZ", "application/octet-stream")
    assert unsupported.status_code == 415

    mismatch = post_upload(test_client, headers, "fake.png", b"not a png", "image/png")
    assert mismatch.status_code == 415


def test_upload_rejects_file_over_limit(client):
    test_client, _ = client
    response = post_upload(
        test_client,
        {"X-Server-Key": server.SERVER_AUTH_KEY},
        "large.txt",
        b"12345" * 300,
        "text/plain",
    )
    assert response.status_code == 413


def test_websocket_rejects_untrusted_origins(client):
    test_client, _ = client

    with test_client.websocket_connect(
        "/extension/ws",
        headers={"Origin": "https://evil.example"},
    ) as websocket:
        with pytest.raises(WebSocketDisconnect):
            websocket.receive_json()


def test_generated_image_is_saved_as_persistent_command_artifact(client, monkeypatch, tmp_path):
    import base64

    test_client, _ = client
    workspace = tmp_path / "workspace"
    monkeypatch.setattr(server, "WORKSPACE_DIR", str(workspace))
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    created = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "Generate a simple icon"},
    )
    task = created.json()
    token = "artifact-save-session"
    server.ACTIVE_SESSION_TOKENS.add(token)

    png = b"\x89PNG\r\n\x1a\n" + b"test-image-bytes"
    data_uri = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    try:
        saved = test_client.post(
            "/extension/save-image",
            headers={**headers, "X-Session-Token": token},
            json={
                "base64": data_uri,
                "command_id": task["id"],
                "request_id": task["request_id"],
            },
        )

        assert saved.status_code == 200
        artifact = saved.json()["artifact"]
        assert artifact["mime_type"] == "image/png"
        assert artifact["command_id"] == task["id"]

        status = test_client.get(f"/api/v1/commands/{task['id']}", headers=headers)
        assert status.json()["artifacts"][0]["artifact_id"] == artifact["artifact_id"]

        listed = test_client.get(
            "/api/v1/artifacts",
            headers=headers,
            params={"command_id": task["id"]},
        )
        assert listed.status_code == 200
        assert listed.json()["count"] == 1

        downloaded = test_client.get(
            f"/api/v1/artifacts/{artifact['artifact_id']}",
            headers=headers,
        )
        assert downloaded.status_code == 200
        assert downloaded.content == png
        assert "generated_" in downloaded.headers["content-disposition"]
    finally:
        server.ACTIVE_SESSION_TOKENS.discard(token)


def test_generated_image_rejects_mismatched_mime_and_request_id(client, monkeypatch, tmp_path):
    import base64

    test_client, _ = client
    monkeypatch.setattr(server, "WORKSPACE_DIR", str(tmp_path / "workspace"))
    headers = {"X-Server-Key": server.SERVER_AUTH_KEY}
    created = test_client.post(
        "/api/v1/commands",
        headers=headers,
        json={"prompt": "Generate a picture"},
    )
    task = created.json()
    token = "artifact-reject-session"
    server.ACTIVE_SESSION_TOKENS.add(token)
    png = b"\x89PNG\r\n\x1a\n" + b"not-jpeg"
    try:
        mismatch = test_client.post(
            "/extension/save-image",
            headers={**headers, "X-Session-Token": token},
            json={
                "base64": "data:image/jpeg;base64," + base64.b64encode(png).decode("ascii"),
                "command_id": task["id"],
                "request_id": task["request_id"],
            },
        )
        assert mismatch.status_code == 415

        wrong_request = test_client.post(
            "/extension/save-image",
            headers={**headers, "X-Session-Token": token},
            json={
                "base64": "data:image/png;base64," + base64.b64encode(png).decode("ascii"),
                "command_id": task["id"],
                "request_id": "wrong-request-id",
            },
        )
        assert wrong_request.status_code == 409
    finally:
        server.ACTIVE_SESSION_TOKENS.discard(token)


def test_generated_image_rejects_active_svg_content(client):
    import base64

    test_client, _ = client
    token = "artifact-svg-reject-session"
    server.ACTIVE_SESSION_TOKENS.add(token)
    unsafe_svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    try:
        response = test_client.post(
            "/extension/save-image",
            headers={
                "X-Server-Key": server.SERVER_AUTH_KEY,
                "X-Session-Token": token,
            },
            json={
                "base64": "data:image/svg+xml;base64," + base64.b64encode(unsafe_svg).decode("ascii")
            },
        )
        assert response.status_code == 415

        event_svg = b'<svg xmlns="http://www.w3.org/2000/svg" onmouseover="alert(1)"></svg>'
        event_response = test_client.post(
            "/extension/save-image",
            headers={
                "X-Server-Key": server.SERVER_AUTH_KEY,
                "X-Session-Token": token,
            },
            json={
                "base64": "data:image/svg+xml;base64," + base64.b64encode(event_svg).decode("ascii")
            },
        )
        assert event_response.status_code == 415
    finally:
        server.ACTIVE_SESSION_TOKENS.discard(token)


def test_create_command_rejects_attachment_batch_over_total_size_limit(client, monkeypatch):
    test_client, _ = client

    def fake_metadata(upload_id):
        return {
            "upload_id": upload_id,
            "name": upload_id + ".pdf",
            "mime_type": "application/pdf",
            "size": 30 * 1024 * 1024,
            "sha256": "0" * 64,
            "created_at": "2026-12-25T00:00:00+00:00",
            "expires_at": "2026-12-25T01:00:00+00:00",
        }

    monkeypatch.setattr(server.UPLOAD_STORE, "public_metadata", fake_metadata)
    response = test_client.post(
        "/api/v1/commands",
        headers={"X-Server-Key": server.SERVER_AUTH_KEY},
        json={"prompt": "Analyze both", "attachments": ["first", "second"]},
    )
    assert response.status_code == 413


def test_upload_preserves_utf8_filename_without_multipart(client):
    test_client, _ = client
    uploaded = post_upload(
        test_client,
        {"X-Server-Key": server.SERVER_AUTH_KEY},
        "zażółć.txt",
        "Treść".encode("utf-8"),
        "text/plain",
    )

    assert uploaded.status_code == 201
    assert uploaded.json()["name"] == "zażółć.txt"
