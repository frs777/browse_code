"""In-memory lifecycle manager for commands sent to the active browser tab."""

import asyncio
import copy
import uuid
from datetime import datetime, timezone


class CommandManager:
    TERMINAL_STATES = {"completed", "failed", "timeout", "cancelled"}
    ACTIVE_STATES = {
        "queued",
        "dispatched",
        "accepted",
        "uploading_attachments",
        "generating",
        "collecting_artifacts",
    }

    def __init__(self, max_queue=20, max_history=200):
        self.max_queue = max(1, int(max_queue))
        self.max_history = max(1, int(max_history))
        self._tasks = {}
        self._queue = asyncio.Queue()
        self._lock = asyncio.Lock()

    @staticmethod
    def _now():
        return datetime.now(timezone.utc).isoformat()

    @staticmethod
    def _snapshot(task):
        return copy.deepcopy(task)

    async def submit(
        self,
        *,
        prompt,
        kind="text",
        attachments=None,
        new_chat=False,
        timeout_seconds=240,
        client_request_id=None,
    ):
        prompt = str(prompt or "").strip()
        if not prompt:
            raise ValueError("PROMPT_REQUIRED")
        if len(prompt) > 100_000:
            raise ValueError("PROMPT_TOO_LARGE")
        if kind not in {"text", "image"}:
            raise ValueError("INVALID_COMMAND_KIND")
        if not isinstance(timeout_seconds, int) or not 5 <= timeout_seconds <= 1800:
            raise ValueError("INVALID_TIMEOUT")
        attachments = list(attachments or [])
        if len(attachments) > 10:
            raise ValueError("TOO_MANY_ATTACHMENTS")

        async with self._lock:
            queued = sum(task["status"] == "queued" for task in self._tasks.values())
            if queued >= self.max_queue:
                raise ValueError("QUEUE_FULL")

            if client_request_id:
                for existing in self._tasks.values():
                    if existing.get("client_request_id") == client_request_id:
                        if (
                            existing["prompt"] == prompt
                            and existing["kind"] == kind
                            and existing["attachments"] == attachments
                        ):
                            return self._snapshot(existing)
                        raise ValueError("IDEMPOTENCY_CONFLICT")

            now = self._now()
            task = {
                "id": str(uuid.uuid4()),
                "request_id": str(uuid.uuid4()),
                "client_request_id": client_request_id,
                "prompt": prompt,
                "kind": kind,
                "attachments": attachments,
                "new_chat": bool(new_chat),
                "timeout_seconds": timeout_seconds,
                "status": "queued",
                "created_at": now,
                "updated_at": now,
                "result": None,
                "artifacts": [],
                "error": None,
            }
            self._tasks[task["id"]] = task
            await self._queue.put(task["id"])
            self._prune()
            return self._snapshot(task)

    def _prune(self):
        if len(self._tasks) <= self.max_history:
            return
        terminal = [
            task_id
            for task_id, task in self._tasks.items()
            if task["status"] in self.TERMINAL_STATES
        ]
        for task_id in terminal:
            if len(self._tasks) <= self.max_history:
                break
            self._tasks.pop(task_id, None)

    async def next_command(self):
        while True:
            try:
                task_id = self._queue.get_nowait()
            except asyncio.QueueEmpty:
                return None
            async with self._lock:
                task = self._tasks.get(task_id)
                if not task or task["status"] != "queued":
                    continue
                task["status"] = "dispatched"
                task["updated_at"] = self._now()
                return self._snapshot(task)

    async def wait_next_command(self):
        while True:
            task_id = await self._queue.get()
            async with self._lock:
                task = self._tasks.get(task_id)
                if not task or task["status"] != "queued":
                    continue
                task["status"] = "dispatched"
                task["updated_at"] = self._now()
                return self._snapshot(task)

    async def get(self, task_id):
        async with self._lock:
            task = self._tasks.get(task_id)
            return self._snapshot(task) if task else None

    async def _set_status(self, task_id, status):
        async with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return None
            if task["status"] in self.TERMINAL_STATES:
                return self._snapshot(task)
            task["status"] = status
            task["updated_at"] = self._now()
            return self._snapshot(task)

    async def mark_accepted(self, task_id):
        return await self._set_status(task_id, "accepted")

    async def mark_uploading(self, task_id):
        return await self._set_status(task_id, "uploading_attachments")

    async def mark_generating(self, task_id):
        return await self._set_status(task_id, "generating")

    async def mark_collecting_artifacts(self, task_id):
        return await self._set_status(task_id, "collecting_artifacts")

    async def add_artifact(self, task_id, artifact):
        async with self._lock:
            task = self._tasks.get(task_id)
            if not task or task["status"] in self.TERMINAL_STATES:
                return None
            artifact_id = artifact.get("artifact_id")
            if not artifact_id:
                raise ValueError("ARTIFACT_ID_REQUIRED")
            if not any(item.get("artifact_id") == artifact_id for item in task["artifacts"]):
                task["artifacts"].append(copy.deepcopy(artifact))
            task["status"] = "collecting_artifacts"
            task["updated_at"] = self._now()
            return self._snapshot(task)

    async def complete(self, task_id, *, text="", artifacts=None):
        async with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return None
            if task["status"] in self.TERMINAL_STATES:
                return self._snapshot(task)
            task["status"] = "completed"
            task["result"] = {"text": str(text or "")}
            merged_artifacts = {item["artifact_id"]: item for item in task["artifacts"]}
            for item in artifacts or []:
                artifact_id = item.get("artifact_id")
                if artifact_id:
                    merged_artifacts[artifact_id] = copy.deepcopy(item)
            task["artifacts"] = list(merged_artifacts.values())
            task["updated_at"] = self._now()
            return self._snapshot(task)

    async def fail(self, task_id, *, code="COMMAND_FAILED", message="Command failed", timeout=False):
        async with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return None
            if task["status"] in self.TERMINAL_STATES:
                return self._snapshot(task)
            task["status"] = "timeout" if timeout else "failed"
            task["error"] = {"code": str(code), "message": str(message)}
            task["updated_at"] = self._now()
            return self._snapshot(task)

    async def cancel(self, task_id):
        async with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return None
            if task["status"] in self.TERMINAL_STATES:
                return self._snapshot(task)
            task["status"] = "cancelled"
            task["updated_at"] = self._now()
            return self._snapshot(task)

    async def fail_active(self, *, code="EXTENSION_DISCONNECTED", message="Extension disconnected"):
        async with self._lock:
            failed = []
            for task in self._tasks.values():
                if task["status"] in self.ACTIVE_STATES - {"queued"}:
                    task["status"] = "failed"
                    task["error"] = {"code": code, "message": message}
                    task["updated_at"] = self._now()
                    failed.append(self._snapshot(task))
            return failed
