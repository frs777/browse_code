"""Persistent metadata index for generated artifacts in the workspace."""

import hashlib
import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path


class ArtifactStore:
    def __init__(self):
        pass

    @staticmethod
    def _workspace(workspace_root):
        return Path(workspace_root).expanduser().resolve()

    @classmethod
    def _directories(cls, workspace_root):
        workspace = cls._workspace(workspace_root)
        creations = workspace / "agent-creations"
        creations.mkdir(parents=True, exist_ok=True, mode=0o700)
        creations = creations.resolve()
        if not creations.is_relative_to(workspace):
            raise ValueError("ARTIFACT_PATH_OUTSIDE_WORKSPACE")
        metadata_dir = creations / ".bc-artifacts"
        metadata_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        metadata_dir = metadata_dir.resolve()
        if not metadata_dir.is_relative_to(creations):
            raise ValueError("ARTIFACT_METADATA_PATH_INVALID")
        return workspace, creations, metadata_dir

    def register(
        self,
        *,
        workspace_root,
        file_path,
        mime_type,
        command_id=None,
        request_id=None,
    ):
        workspace, creations, metadata_dir = self._directories(workspace_root)
        path = Path(file_path).resolve()
        if not path.is_file() or not path.is_relative_to(creations):
            raise ValueError("ARTIFACT_PATH_OUTSIDE_CREATIONS")
        if not str(mime_type or "").startswith("image/"):
            raise ValueError("INVALID_ARTIFACT_MIME")

        content = path.read_bytes()
        artifact_id = str(uuid.uuid4())
        metadata = {
            "artifact_id": artifact_id,
            "name": path.name,
            "mime_type": mime_type,
            "size": len(content),
            "sha256": hashlib.sha256(content).hexdigest(),
            "created_at": datetime.now(timezone.utc).isoformat(),
            "relative_path": path.relative_to(workspace).as_posix(),
            "command_id": command_id,
            "request_id": request_id,
            "download_url": f"/api/v1/artifacts/{artifact_id}",
        }

        sidecar = metadata_dir / f"{artifact_id}.json"
        descriptor = os.open(sidecar, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
                json.dump(metadata, stream, ensure_ascii=False, indent=2)
        except Exception:
            sidecar.unlink(missing_ok=True)
            raise
        return metadata

    def _read_record(self, workspace_root, artifact_id):
        workspace, creations, metadata_dir = self._directories(workspace_root)
        try:
            parsed_id = str(uuid.UUID(str(artifact_id)))
        except (ValueError, TypeError, AttributeError):
            return None, None
        sidecar = metadata_dir / f"{parsed_id}.json"
        try:
            metadata = json.loads(sidecar.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None, None

        if not isinstance(metadata, dict) or metadata.get("artifact_id") != parsed_id:
            return None, None
        relative_path = metadata.get("relative_path")
        if not isinstance(relative_path, str):
            return None, None
        path = (workspace / relative_path).resolve()
        if (
            not path.is_relative_to(creations)
            or not path.is_file()
            or metadata.get("name") != path.name
            or not str(metadata.get("mime_type", "")).startswith("image/")
        ):
            return None, None
        return metadata, path

    def get(self, workspace_root, artifact_id):
        metadata, _path = self._read_record(workspace_root, artifact_id)
        return metadata

    def get_path(self, workspace_root, artifact_id):
        _metadata, path = self._read_record(workspace_root, artifact_id)
        return path

    def list(self, workspace_root, *, command_id=None):
        _workspace, _creations, metadata_dir = self._directories(workspace_root)
        artifacts = []
        for sidecar in metadata_dir.glob("*.json"):
            try:
                artifact_id = sidecar.stem
                metadata, _path = self._read_record(workspace_root, artifact_id)
            except OSError:
                continue
            if not metadata:
                continue
            if command_id and metadata.get("command_id") != command_id:
                continue
            artifacts.append(metadata)
        artifacts.sort(key=lambda item: item.get("created_at", ""), reverse=True)
        return artifacts
