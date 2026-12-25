import os
import sys
import json
import argparse
import mimetypes
import time
import uuid
import shutil
import platform
import subprocess
import webbrowser
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote
from urllib.request import Request, urlopen
from pathlib import Path

# ── Rich TUI imports ──────────────────────────────────────
from rich.console import Console
from rich.panel import Panel
from rich.text import Text
from rich.table import Table
from rich.prompt import Prompt, Confirm
from rich import box

console = Console()

PORT = 5505
HOST = "127.0.0.1"

ASCII_BROWSE = [
    "██████╗ ██████╗  ██████╗ ██╗    ██╗███████╗███████╗    ",
    "██╔══██╗██╔══██╗██╔═══██╗██║    ██║██╔════╝██╔════╝   ",
    "██████╔╝██████╔╝██║   ██║██║ █╗ ██║███████╗█████╗     ",
    "██╔══██╗██╔══██╗██║   ██║██║███╗██║╚════██║██╔══╝     ",
    "██████╔╝██║  ██║╚██████╔╝╚███╔███╔╝███████║███████╗██╗",
    "╚═════╝ ╚═╝  ╚═╝ ╚═════╝  ╚══╝╚══╝ ╚══════╝╚══════╝╚═╝ "
]

ASCII_CODE = [
    "██████╗ ██████╗ ██████╗ ███████╗",
    "██╔════╝██╔═══██╗██╔══██╗██╔════╝",
    "██║     ██║   ██║██║  ██║█████╗  ",
    "██║     ██║   ██║██║  ██║██╔══╝  ",
    "╚██████╗╚██████╔╝██████╔╝███████╗",
    "╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝"
]


def get_data_dir():
    """Return ~/.browse_code, creating it if needed."""
    data_dir = Path.home() / ".browse_code"
    data_dir.mkdir(exist_ok=True)
    return data_dir


def copy_to_clipboard(text):
    """Copy text to the system clipboard (cross-platform)."""
    try:
        system = platform.system()
        if system == "Windows":
            subprocess.run("clip", input=text.encode("utf-8"), check=True)
        elif system == "Darwin":
            subprocess.run("pbcopy", input=text.encode("utf-8"), check=True)
        else:
            try:
                subprocess.run(
                    ["xclip", "-selection", "clipboard"],
                    input=text.encode("utf-8"),
                    check=True,
                )
            except FileNotFoundError:
                subprocess.run(
                    ["xsel", "--clipboard", "--input"],
                    input=text.encode("utf-8"),
                    check=True,
                )
        return True
    except Exception:
        return False


def print_banner():
    """Print the Browse Code ASCII art banner."""
    console.print()
    for b, c in zip(ASCII_BROWSE, ASCII_CODE):
        console.print(f"[bold green]{b}[/bold green][bold red]{c}[/bold red]")


def setup_extension():
    """First-time setup: open Chrome, guide the user."""
    data_dir = get_data_dir()
    ext_dest = data_dir / "extension"

    print_banner()
    console.print(
        Panel(
            "[bold]First Time Setup[/bold]\n\n"
            "Browse Code needs a Chrome extension to connect\n"
            "your browser to the local server.",
            border_style="green",
            box=box.ROUNDED,
            padding=(1, 2),
            expand=False,
        )
    )

    if not Confirm.ask("\n  Do you want to set up the extension now?", default=True):
        console.print("  [dim]Skipped. Re-run 'BC' anytime to set it up.[/dim]")
        return False

    ext_chrome = data_dir / "extension_chrome"
    ext_firefox = data_dir / "extension_firefox"

    console.print()
    console.print("  [green]Extensions ready![/green]")
    console.print()

    # Copy chrome path to clipboard by default
    copied = copy_to_clipboard(str(ext_chrome))

    # Open chrome://extensions (for Chromium browsers)
    console.print("  [green]Opening extensions page (for Chrome/Edge)...[/green]")
    webbrowser.open("chrome://extensions/")

    # Setup instructions
    steps = Table(
        show_header=False,
        box=box.SIMPLE,
        padding=(0, 2),
        show_edge=False,
    )
    steps.add_column("step", style="bold green", width=4)
    steps.add_column("instruction")

    steps.add_row("", "[cyan][bold]For Chrome / Edge:[/bold][/cyan]")
    steps.add_row("1.", "Enable [bold]Developer mode[/bold] in the top right")
    steps.add_row(
        "2.",
        f"Click [bold]Load unpacked[/bold] and select this folder:\n[cyan]{ext_chrome}[/cyan]"
        + (" [dim](Copied!)[/dim]" if copied else ""),
    )
    steps.add_row("", "")
    steps.add_row("", "[cyan][bold]For Firefox:[/bold][/cyan]")
    steps.add_row("1.", "Open [bold]about:debugging[/bold] and click [bold]This Firefox[/bold]")
    steps.add_row("2.", f"Click [bold]Load Temporary Add-on[/bold] and select [bold]manifest.json[/bold] inside:\n[cyan]{ext_firefox}[/cyan]")

    console.print(
        Panel(
            steps,
            title="[bold]Installation Steps[/bold]",
            border_style="blue",
            box=box.ROUNDED,
            padding=(1, 2),
            expand=False,
        )
    )

    # Ask user to confirm they installed it
    Confirm.ask("\n  [yellow]Did you finish installing it?[/yellow]", default=True)

    # Create marker file
    marker = data_dir / ".installed"
    marker.touch()

    return True


def print_server_header():
    """Print the server startup header."""
    info = Table.grid(padding=(0, 2))
    info.add_column(style="dim", justify="right")
    info.add_column()

    from .server import SERVER_AUTH_KEY
    from . import __version__
    
    info.add_row("Endpoint", f"[bold]http://{HOST}:{PORT}[/bold]")
    info.add_row("Extension", "[yellow]Waiting for connection...[/yellow]")
    info.add_row("Auth Key", f"[bold cyan]{SERVER_AUTH_KEY}[/bold cyan]")
    info.add_row("Version", f"[dim]{__version__}[/dim]")
    info.add_row("Status", "[bold green]Running[/bold green]")

    console.print(
        Panel(
            info,
            title="[bold green]Agent Bridge Backend[/bold green]",
            title_align="center",
            subtitle="[dim]Press Ctrl+C to stop[/dim]",
            subtitle_align="right",
            border_style="green",
            box=box.ROUNDED,
            padding=(1, 2),
            expand=False,
        )
    )
    console.print()


def load_server_key(api_key=None):
    """Read the existing local server key without creating or changing it."""
    if api_key:
        return api_key
    environment_key = os.environ.get("BC_API_KEY")
    if environment_key:
        return environment_key
    key_path = Path.home() / ".browse_code_key"
    if not key_path.is_file():
        raise RuntimeError(f"Server key not found at {key_path}. Start BC once and configure the extension first.")
    key = key_path.read_text(encoding="utf-8").strip()
    if not key:
        raise RuntimeError(f"Server key file is empty: {key_path}")
    return key


def api_request(method, path, payload=None, *, api_url=None, api_key=None, timeout=30):
    """Call the local BC API using the existing server key."""
    base_url = (api_url or os.environ.get("BC_API_URL") or f"http://{HOST}:{PORT}").rstrip("/")
    headers = {"X-Server-Key": load_server_key(api_key), "Accept": "application/json"}
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"

    request = Request(base_url + path, data=body, headers=headers, method=method.upper())
    try:
        with urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except HTTPError as error:
        try:
            details = json.loads(error.read().decode("utf-8"))
            message = details.get("detail", details)
        except Exception:
            message = error.reason
        raise RuntimeError(f"HTTP {error.code}: {message}") from error
    except URLError as error:
        raise RuntimeError(f"Cannot connect to BC API at {base_url}: {error.reason}") from error

    if not raw:
        return {}
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RuntimeError("BC API returned a non-JSON response.") from error


def upload_file(file_path, *, api_url=None, api_key=None, timeout=60):
    """Upload one local file using multipart/form-data."""
    path = Path(file_path).expanduser()
    if not path.is_file():
        raise RuntimeError(f"Upload file does not exist or is not a regular file: {path}")
    if path.stat().st_size > 25 * 1024 * 1024:
        raise RuntimeError(f"File exceeds the current 25 MiB upload limit: {path.name}")

    content = path.read_bytes()
    mime_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    boundary = "BCUpload" + uuid.uuid4().hex
    ascii_stem = "".join(
        character for character in path.stem
        if 32 <= ord(character) < 127 and character not in {'"', "\\"}
    ).strip(". ")
    ascii_suffix = "".join(
        character for character in path.suffix
        if 32 <= ord(character) < 127 and character not in {'"', "\\"}
    )
    fallback_name = (ascii_stem or "upload") + ascii_suffix
    disposition = (
        f'Content-Disposition: form-data; name="file"; filename="{fallback_name}"; '
        f"filename*=UTF-8''{quote(path.name)}\\r\\n"
    )
    body = (
        f"--{boundary}\\r\\n".encode("ascii")
        + disposition.encode("utf-8")
        + f"Content-Type: {mime_type}\\r\\n\\r\\n".encode("ascii")
        + content
        + f"\\r\\n--{boundary}--\\r\\n".encode("ascii")
    )
    base_url = (api_url or os.environ.get("BC_API_URL") or f"http://{HOST}:{PORT}").rstrip("/")
    request = Request(
        base_url + "/api/v1/uploads",
        data=body,
        headers={
            "X-Server-Key": load_server_key(api_key),
            "Accept": "application/json",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except HTTPError as error:
        try:
            details = json.loads(error.read().decode("utf-8"))
            message = details.get("detail", details)
        except Exception:
            message = error.reason
        raise RuntimeError(f"Upload failed with HTTP {error.code}: {message}") from error
    except URLError as error:
        raise RuntimeError(f"Cannot connect to BC API at {base_url}: {error.reason}") from error

    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RuntimeError("BC API returned an invalid upload response.") from error


def download_artifact(
    artifact_id,
    *,
    api_url=None,
    api_key=None,
    output_path=None,
    overwrite=False,
    timeout=60,
):
    """Download one generated artifact without silently overwriting local files."""
    base_url = (api_url or os.environ.get("BC_API_URL") or f"http://{HOST}:{PORT}").rstrip("/")
    request = Request(
        base_url + f"/api/v1/artifacts/{artifact_id}",
        headers={
            "X-Server-Key": load_server_key(api_key),
            "Accept": "*/*",
        },
        method="GET",
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            content = response.read(25 * 1024 * 1024 + 1)
            disposition = response.headers.get("Content-Disposition", "")
    except HTTPError as error:
        try:
            details = json.loads(error.read().decode("utf-8"))
            message = details.get("detail", details)
        except Exception:
            message = error.reason
        raise RuntimeError(f"Artifact download failed with HTTP {error.code}: {message}") from error
    except URLError as error:
        raise RuntimeError(f"Cannot connect to BC API at {base_url}: {error.reason}") from error

    if len(content) > 25 * 1024 * 1024:
        raise RuntimeError("Downloaded artifact exceeds the 25 MiB limit.")

    filename = None
    if "filename*=" in disposition:
        encoded_name = disposition.split("filename*=", 1)[1].split(";", 1)[0].strip().strip('"')
        if "''" in encoded_name:
            filename = unquote(encoded_name.split("''", 1)[1])
    if not filename and "filename=" in disposition:
        filename = disposition.split("filename=", 1)[1].split(";", 1)[0].strip().strip('"')
    if filename:
        filename = Path(filename.replace("\\", "/")).name
    target = Path(output_path).expanduser() if output_path else Path(filename or f"{artifact_id}.bin")

    if target.exists() and not overwrite:
        raise RuntimeError(f"Output file already exists: {target}. Use --overwrite to replace it.")
    if not target.parent.is_dir():
        raise RuntimeError(f"Output directory does not exist: {target.parent}")

    temporary = target.with_name(target.name + ".bc-download-" + uuid.uuid4().hex + ".part")
    try:
        with temporary.open("xb") as stream:
            stream.write(content)
        if overwrite:
            os.replace(temporary, target)
        else:
            os.link(temporary, target)
            temporary.unlink()
    except FileExistsError as error:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(f"Output file already exists: {target}. Use --overwrite to replace it.") from error
    except OSError as error:
        temporary.unlink(missing_ok=True)
        raise RuntimeError(f"Could not write artifact to {target}: {error}") from error
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return target


def build_parser():
    parser = argparse.ArgumentParser(
        prog="BC",
        description="Browse Code command-line client and local server.",
    )
    subparsers = parser.add_subparsers(dest="command")

    def add_connection_options(command_parser):
        command_parser.add_argument(
            "--api-url",
            default=os.environ.get("BC_API_URL", f"http://{HOST}:{PORT}"),
            help="Local BC API base URL.",
        )
        command_parser.add_argument(
            "--api-key",
            default=None,
            help="Server key; defaults to BC_API_KEY or ~/.browse_code_key.",
        )

    send_parser = subparsers.add_parser("send", help="Send a prompt to the active Gemini tab.")
    add_connection_options(send_parser)
    send_parser.add_argument("--file", dest="files", action="append", default=[], metavar="PATH", help="Attach a local file; may be repeated.")
    send_parser.add_argument("--new-chat", action="store_true", help="Start a new Gemini conversation.")
    send_parser.add_argument("--timeout", type=int, default=240, help="Gemini task timeout in seconds.")
    send_parser.add_argument("--wait-timeout", type=int, default=None, help="Maximum time to wait for the result.")
    send_parser.add_argument("--interval", type=float, default=1.0, help="Polling interval in seconds.")
    send_parser.add_argument("--no-wait", action="store_true", help="Return the task ID without waiting.")
    send_parser.add_argument("prompt", nargs="+", help="Prompt text.")

    status_parser = subparsers.add_parser("status", help="Show a command's current status.")
    add_connection_options(status_parser)
    status_parser.add_argument("command_id")

    wait_parser = subparsers.add_parser("wait", help="Wait for a command to finish.")
    add_connection_options(wait_parser)
    wait_parser.add_argument("--timeout", type=int, default=1800, help="Maximum wait in seconds.")
    wait_parser.add_argument("--interval", type=float, default=1.0, help="Polling interval in seconds.")
    wait_parser.add_argument("command_id")

    cancel_parser = subparsers.add_parser("cancel", help="Cancel a queued or active command.")
    add_connection_options(cancel_parser)
    cancel_parser.add_argument("command_id")

    artifacts_parser = subparsers.add_parser("artifacts", help="List or download generated artifacts.")
    artifact_subparsers = artifacts_parser.add_subparsers(dest="artifact_action", required=True)

    artifacts_list_parser = artifact_subparsers.add_parser("list", help="List generated artifacts.")
    add_connection_options(artifacts_list_parser)
    artifacts_list_parser.add_argument("--task", default=None, help="Filter by command task ID.")

    artifacts_download_parser = artifact_subparsers.add_parser("download", help="Download one artifact.")
    add_connection_options(artifacts_download_parser)
    artifacts_download_parser.add_argument("artifact_id")
    artifacts_download_parser.add_argument("--output", default=None, help="Output file path.")
    artifacts_download_parser.add_argument("--overwrite", action="store_true", help="Allow replacing an existing output file.")

    return parser


def print_task(task):
    console.print(f"[bold]Task:[/bold] {task.get('id', '?')}")
    console.print(f"[bold]Status:[/bold] {task.get('status', 'unknown')}")
    if task.get("request_id"):
        console.print(f"[dim]Request ID: {task['request_id']}[/dim]")
    result = task.get("result") or {}
    if result.get("text"):
        console.print(result["text"])
    for artifact in task.get("artifacts") or []:
        console.print(f"[cyan]Artifact:[/cyan] {artifact.get('name') or artifact.get('artifact_id')} ({artifact.get('mime_type', 'unknown MIME')})")
    if task.get("error"):
        error = task["error"]
        console.print(f"[red]{error.get('code', 'ERROR')}: {error.get('message', 'Unknown error')}[/red]")


def wait_for_command(command_id, *, wait_timeout=1800, interval=1.0, api_url=None, api_key=None):
    deadline = time.monotonic() + max(1, wait_timeout)
    last_status = None
    while True:
        task = api_request(
            "GET",
            f"/api/v1/commands/{command_id}",
            api_url=api_url,
            api_key=api_key,
        )
        status = task.get("status", "unknown")
        if status != last_status:
            console.print(f"[dim]Task {command_id}: {status}[/dim]")
            last_status = status

        if status == "completed":
            print_task(task)
            return 0
        if status in {"failed", "timeout", "cancelled"}:
            print_task(task)
            return 1
        if time.monotonic() >= deadline:
            console.print(f"[red]Wait timeout expired for task {command_id}; the task may still be running.[/red]")
            return 2
        time.sleep(max(0.1, interval))


def print_artifact(artifact):
    console.print(f"[bold]{artifact.get('name', 'unnamed artifact')}[/bold]")
    console.print(f"  ID: {artifact.get('artifact_id', '?')}")
    console.print(f"  MIME: {artifact.get('mime_type', 'unknown')}")
    console.print(f"  Size: {artifact.get('size', 0)} bytes")
    if artifact.get("relative_path"):
        console.print(f"  Workspace path: {artifact['relative_path']}")
    if artifact.get("command_id"):
        console.print(f"  Task: {artifact['command_id']}")
    if artifact.get("request_id"):
        console.print(f"  Request ID: {artifact['request_id']}")


def run_cli_command(args):
    if args.command == "send":
        prompt = " ".join(args.prompt).strip()
        if not prompt:
            console.print("[red]Prompt cannot be empty.[/red]")
            return 2
        attachments = []
        for file_path in args.files:
            metadata = upload_file(
                file_path,
                api_url=args.api_url,
                api_key=args.api_key,
            )
            attachments.append(metadata["upload_id"])
            console.print(f"[dim]Uploaded: {metadata['name']} ({metadata['size']} bytes)[/dim]")
        task = api_request(
            "POST",
            "/api/v1/commands",
            {
                "prompt": prompt,
                "kind": "text",
                "attachments": attachments,
                "new_chat": args.new_chat,
                "timeout_seconds": args.timeout,
                "client_request_id": str(uuid.uuid4()),
            },
            api_url=args.api_url,
            api_key=args.api_key,
        )
        console.print(f"[green]Accepted task:[/green] {task['id']}")
        console.print(f"[dim]Request ID: {task.get('request_id', 'not supplied')}[/dim]")
        if args.no_wait:
            return 0
        return wait_for_command(
            task["id"],
            wait_timeout=args.wait_timeout or max(args.timeout + 30, 300),
            interval=args.interval,
            api_url=args.api_url,
            api_key=args.api_key,
        )

    if args.command == "status":
        task = api_request(
            "GET",
            f"/api/v1/commands/{args.command_id}",
            api_url=args.api_url,
            api_key=args.api_key,
        )
        print_task(task)
        return 0

    if args.command == "wait":
        return wait_for_command(
            args.command_id,
            wait_timeout=args.timeout,
            interval=args.interval,
            api_url=args.api_url,
            api_key=args.api_key,
        )

    if args.command == "cancel":
        task = api_request(
            "POST",
            f"/api/v1/commands/{args.command_id}/cancel",
            api_url=args.api_url,
            api_key=args.api_key,
        )
        print_task(task)
        return 0

    if args.command == "artifacts":
        if args.artifact_action == "list":
            path = "/api/v1/artifacts"
            if args.task:
                path += "?command_id=" + quote(args.task, safe="")
            result = api_request(
                "GET",
                path,
                api_url=args.api_url,
                api_key=args.api_key,
            )
            artifacts = result.get("artifacts") or []
            if not artifacts:
                console.print("[dim]No generated artifacts found.[/dim]")
            for artifact in artifacts:
                print_artifact(artifact)
            return 0

        if args.artifact_action == "download":
            target = download_artifact(
                args.artifact_id,
                api_url=args.api_url,
                api_key=args.api_key,
                output_path=args.output,
                overwrite=args.overwrite,
            )
            console.print(f"[green]Downloaded artifact:[/green] {target}")
            return 0

    return run_server()


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        return run_cli_command(args)
    except RuntimeError as error:
        console.print(f"[red]{error}[/red]")
        return 1


def run_server():
    data_dir = get_data_dir()
    marker = data_dir / ".installed"

    # Copy pre-separated browser-specific extension folders
    ext_chrome = data_dir / "extension_chrome"
    ext_firefox = data_dir / "extension_firefox"
    pkg_ext_chrome = Path(__file__).parent / "extension_chrome"
    pkg_ext_firefox = Path(__file__).parent / "extension_firefox"
    try:
        import shutil
        
        # Chrome extension
        shutil.copytree(pkg_ext_chrome, ext_chrome, dirs_exist_ok=True)
        # Firefox extension
        shutil.copytree(pkg_ext_firefox, ext_firefox, dirs_exist_ok=True)
            
    except Exception:
        pass

    if not marker.exists():
        result = setup_extension()
        if not result:
            return
    else:
        print_banner()

    print_server_header()

    try:
        from .server import app
    except ImportError:
        from server import app

    import uvicorn
    import sys
    import asyncio
    
    if sys.platform == "win32":
        try:
            asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
        except Exception:
            pass

    uvicorn.run(app, host=HOST, port=PORT, access_log=False)


if __name__ == "__main__":
    sys.exit(main())
