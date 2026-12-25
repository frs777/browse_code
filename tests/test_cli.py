import pytest

from browse_code import cli


def test_send_parser_accepts_prompt_new_chat_timeout_no_wait_and_files():
    args = cli.build_parser().parse_args([
        "send", "--file", "one.pdf", "--file", "two.txt",
        "--new-chat", "--timeout", "90", "--no-wait", "Analyze", "this"
    ])

    assert args.command == "send"
    assert args.prompt == ["Analyze", "this"]
    assert args.files == ["one.pdf", "two.txt"]
    assert args.new_chat is True
    assert args.timeout == 90
    assert args.no_wait is True


def test_status_wait_and_cancel_subcommands_are_available():
    parser = cli.build_parser()

    assert parser.parse_args(["status", "task-1"]).command == "status"
    wait = parser.parse_args(["wait", "task-2", "--interval", "0.5"])
    assert wait.command == "wait"
    assert wait.interval == 0.5
    assert parser.parse_args(["cancel", "task-3"]).command == "cancel"


def test_send_submits_command_and_can_return_without_waiting(monkeypatch):
    calls = []

    def fake_request(method, path, payload=None, **kwargs):
        calls.append((method, path, payload))
        return {"id": "task-1", "request_id": "request-1", "status": "queued"}

    monkeypatch.setattr(cli, "api_request", fake_request)

    result = cli.main(["send", "--no-wait", "Generate", "a", "summary"])

    assert result == 0
    assert calls == [
        (
            "POST",
            "/api/v1/commands",
            {
                "prompt": "Generate a summary",
                "kind": "text",
                "attachments": [],
                "new_chat": False,
                "timeout_seconds": 240,
                "client_request_id": calls[0][2]["client_request_id"],
            },
        )
    ]
    assert calls[0][2]["client_request_id"]


def test_wait_polls_until_completed_and_prints_result(monkeypatch):
    states = iter([
        {"id": "task-1", "status": "generating"},
        {"id": "task-1", "status": "completed", "result": {"text": "DONE"}, "artifacts": []},
    ])
    monkeypatch.setattr(cli, "api_request", lambda *args, **kwargs: next(states))
    monkeypatch.setattr(cli.time, "sleep", lambda _seconds: None)

    assert cli.wait_for_command("task-1", wait_timeout=2, interval=0.01) == 0


def test_wait_reports_task_failure(monkeypatch):
    monkeypatch.setattr(
        cli,
        "api_request",
        lambda *args, **kwargs: {
            "id": "task-1",
            "status": "failed",
            "error": {"code": "EXTENSION_DISCONNECTED", "message": "tab closed"},
        },
    )

    assert cli.wait_for_command("task-1", wait_timeout=1, interval=0.01) == 1


def test_send_uploads_each_file_before_creating_command(monkeypatch):
    uploaded = []
    created = []

    def fake_upload(path, **kwargs):
        uploaded.append(path)
        return {"upload_id": f"id-{len(uploaded)}", "name": path, "size": 1}

    def fake_request(method, path, payload=None, **kwargs):
        created.append(payload)
        return {"id": "task-files", "request_id": "request-files", "status": "queued"}

    monkeypatch.setattr(cli, "upload_file", fake_upload)
    monkeypatch.setattr(cli, "api_request", fake_request)

    result = cli.main([
        "send", "--file", "first.pdf", "--file", "second.txt",
        "--no-wait", "Compare", "these",
    ])

    assert result == 0
    assert uploaded == ["first.pdf", "second.txt"]
    assert created[0]["attachments"] == ["id-1", "id-2"]
    assert created[0]["prompt"] == "Compare these"


def test_upload_file_sends_multipart_body_and_server_key(monkeypatch, tmp_path):
    file_path = tmp_path / "zażółć.txt"
    file_path.write_bytes("Zażółć".encode("utf-8"))
    captured = {}

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return b'{"upload_id":"upload-1","name":"za\\u017c\\u00f3\\u0142\\u0107.txt","size":8}'

    def fake_urlopen(request, timeout):
        captured["request"] = request
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr(cli, "load_server_key", lambda _key=None: "local-key")
    monkeypatch.setattr(cli, "urlopen", fake_urlopen)

    result = cli.upload_file(file_path, api_url="http://127.0.0.1:5505")

    request = captured["request"]
    assert request.get_method() == "POST"
    assert request.full_url == "http://127.0.0.1:5505/api/v1/uploads"
    assert request.get_header("X-server-key") == "local-key"
    assert request.get_header("Content-type") == "text/plain"
    assert request.get_header("X-file-name") == "za%C5%BC%C3%B3%C5%82%C4%87.txt"
    assert request.data == "Zażółć".encode("utf-8")
    assert result["upload_id"] == "upload-1"


def test_artifacts_parser_supports_list_filter_and_download_options():
    parser = cli.build_parser()

    listing = parser.parse_args(["artifacts", "list", "--task", "task-1"])
    assert listing.command == "artifacts"
    assert listing.artifact_action == "list"
    assert listing.task == "task-1"

    download = parser.parse_args([
        "artifacts", "download", "artifact-1", "--output", "result.png", "--overwrite"
    ])
    assert download.artifact_action == "download"
    assert download.artifact_id == "artifact-1"
    assert download.output == "result.png"
    assert download.overwrite is True


def test_artifacts_list_queries_api_with_optional_task_filter(monkeypatch):
    calls = []

    def fake_request(method, path, **kwargs):
        calls.append((method, path))
        return {"artifacts": [], "count": 0}

    monkeypatch.setattr(cli, "api_request", fake_request)

    assert cli.main(["artifacts", "list", "--task", "task-1"]) == 0
    assert calls == [("GET", "/api/v1/artifacts?command_id=task-1")]


def test_download_artifact_writes_binary_without_overwriting_existing_file(monkeypatch, tmp_path):
    class FakeResponse:
        headers = {"Content-Disposition": 'attachment; filename="generated.png"'}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self, _limit=-1):
            return b"PNG-CONTENT"

    monkeypatch.setattr(cli, "load_server_key", lambda _key=None: "local-key")
    monkeypatch.setattr(cli, "urlopen", lambda *_args, **_kwargs: FakeResponse())

    target = cli.download_artifact(
        "artifact-1",
        api_url="http://127.0.0.1:5505",
        output_path=tmp_path / "result.png",
    )

    assert target == tmp_path / "result.png"
    assert target.read_bytes() == b"PNG-CONTENT"

    with pytest.raises(RuntimeError, match="already exists"):
        cli.download_artifact(
            "artifact-1",
            api_url="http://127.0.0.1:5505",
            output_path=target,
        )


def test_top_level_help_explains_bc_tool_group_and_points_to_usage_guide(capsys):
    parser = cli.build_parser()

    with pytest.raises(SystemExit) as result:
        parser.parse_args(["--help"])

    assert result.value.code == 0
    help_text = capsys.readouterr().out
    assert "BC send" in help_text
    assert "BC artifacts download" in help_text
    assert "docs/BC-CLI.md" in help_text
    assert "currently enabled only for Gemini Web" in help_text
