import os
import subprocess
from pathlib import Path

import pytest


ENGINE_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ENGINE_ROOT / "scripts"


def _executable(path: Path, content: str) -> Path:
    path.write_text(content, encoding="utf-8")
    path.chmod(0o755)
    return path


def test_bc_wrapper_forwards_cli_arguments_to_engine_module(tmp_path):
    captured_args = tmp_path / "args.txt"
    captured_pythonpath = tmp_path / "pythonpath.txt"
    fake_python = _executable(
        tmp_path / "python",
        "#!/usr/bin/env bash\n"
        "printf '%s\\n' \"$@\" > \"$CAPTURE_ARGS\"\n"
        "printf '%s' \"$PYTHONPATH\" > \"$CAPTURE_PYTHONPATH\"\n",
    )
    env = os.environ.copy()
    env.update(
        {
            "BC_PYTHON": str(fake_python),
            "CAPTURE_ARGS": str(captured_args),
            "CAPTURE_PYTHONPATH": str(captured_pythonpath),
        }
    )

    result = subprocess.run(
        [str(SCRIPTS / "BC"), "send", "--no-wait", "exact prompt"],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert captured_args.read_text(encoding="utf-8").splitlines() == [
        "-m",
        "browse_code.cli",
        "send",
        "--no-wait",
        "exact prompt",
    ]
    assert str(ENGINE_ROOT) in captured_pythonpath.read_text(encoding="utf-8").split(os.pathsep)


@pytest.mark.parametrize("action", ["start", "stop", "restart", "status"])
def test_bcs_wrapper_controls_only_the_bcs_systemd_unit(tmp_path, action):
    captured = tmp_path / "systemctl-args.txt"
    fake_systemctl = _executable(
        tmp_path / "systemctl",
        "#!/usr/bin/env bash\n"
        "printf '%s\\n' \"$@\" > \"$CAPTURE_SYSTEMCTL\"\n",
    )
    env = os.environ.copy()
    env.update(
        {
            "BCS_SYSTEMCTL": str(fake_systemctl),
            "CAPTURE_SYSTEMCTL": str(captured),
        }
    )

    result = subprocess.run(
        [str(SCRIPTS / "BCS"), action],
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    expected_args = (
        ["--user", "--no-pager", "--full", "status", "bcs.service"]
        if action == "status"
        else ["--user", action, "bcs.service"]
    )
    assert captured.read_text(encoding="utf-8").splitlines() == expected_args
