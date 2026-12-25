import unittest

from browse_code.server import build_tool_response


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


if __name__ == "__main__":
    unittest.main()
