import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

import browse_code.server as server
from browse_code.server import RequestReplayCache, build_tool_response, tool_exception_result


class ToolResponseTests(unittest.TestCase):
    def test_file_not_found_returns_failed_status_and_client_error_http_code(self):
        response = build_tool_response({"output": "Error: File not found."})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.body, b'{"status":"failed","output":"Error: File not found."}')

    def test_successful_tool_output_returns_success_status_and_ok_http_code(self):
        response = build_tool_response({"output": "sample.py:1: def add_numbers"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.body, b'{"status":"succeeded","output":"sample.py:1: def add_numbers"}')

    def test_missing_output_is_a_failed_response(self):
        response = build_tool_response({})

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.body, b'{"status":"failed","output":"Invalid tool result: missing output."}')

    def test_response_echoes_the_request_id_for_correlation(self):
        response = build_tool_response({"output": "README.md"}, request_id="request-123")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.body,
            b'{"status":"succeeded","output":"README.md","request_id":"request-123"}'
        )

    def test_http_exception_preserves_client_error_status(self):
        result, status_code = tool_exception_result(
            HTTPException(status_code=400, detail="Security Error: Path traversal detected.")
        )

        self.assertEqual(status_code, 400)
        self.assertEqual(result, {"output": "Error: Security Error: Path traversal detected."})

    def test_unexpected_exception_is_reported_as_server_error(self):
        result, status_code = tool_exception_result(RuntimeError("unexpected"))

        self.assertEqual(status_code, 500)
        self.assertEqual(result, {"output": "Error: unexpected"})

    def test_request_replay_cache_rejects_concurrent_duplicate_and_reuses_completed_result(self):
        cache = RequestReplayCache(max_entries=2)
        response = build_tool_response({"output": "sample.py"}, request_id="request-1")

        self.assertEqual(cache.begin("request-1", "tool-a"), ("new", None))
        self.assertEqual(cache.begin("request-1", "tool-a"), ("in_progress", None))
        cache.complete("request-1", response, "tool-a")
        state, cached = cache.begin("request-1", "tool-a")

        self.assertEqual(state, "cached")
        self.assertIs(cached, response)

    def test_request_replay_cache_allows_identical_command_under_a_new_request_id(self):
        cache = RequestReplayCache()

        self.assertEqual(cache.begin("request-1", "tool-a"), ("new", None))
        cache.complete("request-1", build_tool_response({"output": "old"}, request_id="request-1"), "tool-a")
        self.assertEqual(cache.begin("request-2", "tool-a"), ("new", None))

    def test_request_replay_cache_rejects_reuse_of_an_id_for_different_tool_content(self):
        cache = RequestReplayCache()

        self.assertEqual(cache.begin("request-1", "tool-a"), ("new", None))
        cache.complete("request-1", build_tool_response({"output": "old"}, request_id="request-1"), "tool-a")
        self.assertEqual(cache.begin("request-1", "tool-b"), ("conflict", None))

    def test_run_tool_executes_a_duplicate_request_id_only_once_but_allows_a_new_id(self):
        with tempfile.TemporaryDirectory() as workspace:
            Path(workspace, "sample.txt").write_text("fresh content", encoding="utf-8")
            with (
                patch.object(server, "WORKSPACE_DIR", workspace),
                patch.object(server, "verify_server_key"),
                patch.object(server, "verify_session"),
                patch.object(server, "secure_path", wraps=server.secure_path) as secure_path,
            ):
                first_request = server.ToolModel(
                    tool_call="<tool='read'>sample.txt</tool>", request_id="route-replay-test-1"
                )
                first = asyncio.run(server.run_tool(first_request, x_session_token="session", x_server_key="key"))
                replay = asyncio.run(server.run_tool(first_request, x_session_token="session", x_server_key="key"))

                self.assertEqual(secure_path.call_count, 1)
                self.assertEqual(first.body, replay.body)

                new_request = server.ToolModel(
                    tool_call="<tool='read'>sample.txt</tool>", request_id="route-replay-test-2"
                )
                fresh = asyncio.run(server.run_tool(new_request, x_session_token="session", x_server_key="key"))

                self.assertEqual(secure_path.call_count, 2)
                self.assertEqual(fresh.status_code, 200)

                traversal_request = server.ToolModel(
                    tool_call="<tool='view_dir'>..</tool>", request_id="route-path-traversal-test"
                )
                traversal = asyncio.run(server.run_tool(traversal_request, x_session_token="session", x_server_key="key"))
                self.assertEqual(traversal.status_code, 400)
                self.assertIn(b"Security Error: Path traversal detected.", traversal.body)


if __name__ == "__main__":
    unittest.main()
