from browse_code import cli


def test_send_parser_accepts_prompt_new_chat_timeout_and_no_wait():
    args = cli.build_parser().parse_args([
        "send", "--new-chat", "--timeout", "90", "--no-wait", "Analyze", "this"
    ])

    assert args.command == "send"
    assert args.prompt == ["Analyze", "this"]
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
