"""Validated temporary storage for files submitted to Gemini Web."""

import hashlib
import io
import json
import os
import re
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path


MIME_BY_EXTENSION = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".text": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".csv": "text/csv",
    ".tsv": "text/tab-separated-values",
    ".json": "application/json",
    ".xml": "application/xml",
    ".html": "text/html",
    ".htm": "text/html",
    ".yaml": "text/yaml",
    ".yml": "text/yaml",
    ".py": "text/x-python",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".ts": "text/typescript",
    ".tsx": "text/typescript",
    ".jsx": "text/javascript",
    ".css": "text/css",
    ".sql": "application/sql",
    ".sh": "application/x-sh",
    ".toml": "application/toml",
    ".ini": "text/plain",
    ".log": "text/plain",
    ".rtf": "application/rtf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".odt": "application/vnd.oasis.opendocument.text",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".zip": "application/zip",
}

OFFICE_ZIP_ENTRIES = {
    ".docx": "word/document.xml",
    ".xlsx": "xl/workbook.xml",
    ".pptx": "ppt/presentation.xml",
    ".odt": "content.xml",
}


class UploadStore:
    def __init__(self, root, *, max_file_size=25 * 1024 * 1024, retention_seconds=3600):
        self.root = Path(root).expanduser()
        self.max_file_size = int(max_file_size)
        self.retention_seconds = int(retention_seconds)
        self._items = {}

    @staticmethod
    def _safe_filename(filename):
        raw = str(filename or "").replace("\\", "/").split("/")[-1]
        raw = re.sub(r"[\x00-\x1f\x7f]", "", raw).strip().strip(".")
        if not raw:
            raise ValueError("INVALID_FILENAME")
        return raw[:200]

    @staticmethod
    def _detect_mime(extension, content):
        if extension == ".pdf" and content.startswith(b"%PDF-"):
            return "application/pdf"
        if extension == ".png" and content.startswith(b"\x89PNG\r\n\x1a\n"):
            return "image/png"
        if extension in {".jpg", ".jpeg"} and content.startswith(b"\xff\xd8\xff"):
            return "image/jpeg"
        if extension == ".webp" and content.startswith(b"RIFF") and content[8:12] == b"WEBP":
            return "image/webp"
        if extension == ".gif" and content[:6] in {b"GIF87a", b"GIF89a"}:
            return "image/gif"

        if extension in OFFICE_ZIP_ENTRIES or extension == ".zip":
            try:
                with zipfile.ZipFile(io.BytesIO(content)) as archive:
                    names = set(archive.namelist())
                    if extension == ".zip" or OFFICE_ZIP_ENTRIES[extension] in names:
                        return MIME_BY_EXTENSION[extension]
            except (zipfile.BadZipFile, OSError):
                pass
            raise ValueError("INVALID_FILE_CONTENT")

        if extension in {".doc", ".xls"}:
            if content.startswith(bytes.fromhex("D0CF11E0A1B11AE1")):
                return MIME_BY_EXTENSION[extension]
            raise ValueError("INVALID_FILE_CONTENT")

        if extension in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}:
            raise ValueError("INVALID_FILE_CONTENT")

        if extension == ".rtf":
            if content.lstrip().startswith(b"{\\rtf"):
                return "application/rtf"
            raise ValueError("INVALID_FILE_CONTENT")

        expected = MIME_BY_EXTENSION.get(extension)
        if expected and expected.startswith(("text/", "application/")):
            try:
                decoded = content.decode("utf-8-sig")
            except UnicodeDecodeError as error:
                raise ValueError("INVALID_FILE_CONTENT") from error
            if "\\x00" in decoded:
                raise ValueError("INVALID_FILE_CONTENT")
            if extension == ".json":
                try:
                    json.loads(decoded)
                except json.JSONDecodeError as error:
                    raise ValueError("INVALID_FILE_CONTENT") from error
            return expected

        raise ValueError("UNSUPPORTED_FILE_TYPE")

    def cleanup_expired(self):
        now = datetime.now(timezone.utc)
        expired = [
            upload_id
            for upload_id, item in self._items.items()
            if datetime.fromisoformat(item["expires_at"]) <= now
        ]
        for upload_id in expired:
            item = self._items.pop(upload_id)
            try:
                Path(item["path"]).unlink(missing_ok=True)
            except OSError:
                pass

        cutoff = now.timestamp() - self.retention_seconds
        if self.root.is_dir():
            for path in self.root.iterdir():
                try:
                    if path.is_file() and path.stat().st_mtime <= cutoff:
                        path.unlink(missing_ok=True)
                except OSError:
                    pass
        return len(expired)

    def save(self, filename, declared_mime, content):
        content = bytes(content)
        if not content:
            raise ValueError("EMPTY_FILE")
        if len(content) > self.max_file_size:
            raise ValueError("FILE_TOO_LARGE")

        name = self._safe_filename(filename)
        extension = Path(name).suffix.lower()
        mime_type = self._detect_mime(extension, content)
        declared_mime = (declared_mime or "").split(";", 1)[0].strip().lower()
        if (
            declared_mime
            and declared_mime not in {"application/octet-stream", "binary/octet-stream"}
            and declared_mime != mime_type
            and not (declared_mime.startswith("text/") and mime_type.startswith("text/"))
        ):
            raise ValueError("MIME_MISMATCH")

        self.cleanup_expired()
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        upload_id = str(uuid.uuid4())
        stored_name = upload_id + extension
        path = self.root / stored_name
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(descriptor, "wb") as stream:
                stream.write(content)
        except Exception:
            path.unlink(missing_ok=True)
            raise

        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(seconds=self.retention_seconds)
        record = {
            "upload_id": upload_id,
            "name": name,
            "mime_type": mime_type,
            "size": len(content),
            "sha256": hashlib.sha256(content).hexdigest(),
            "created_at": now.isoformat(),
            "expires_at": expires_at.isoformat(),
            "path": str(path),
        }
        self._items[upload_id] = record
        return self.public_metadata(upload_id)

    def public_metadata(self, upload_id):
        self.cleanup_expired()
        item = self._items.get(upload_id)
        if not item:
            return None
        return {
            key: item[key]
            for key in ("upload_id", "name", "mime_type", "size", "sha256", "created_at", "expires_at")
        }

    def get_path(self, upload_id):
        self.cleanup_expired()
        item = self._items.get(upload_id)
        if not item:
            return None
        path = Path(item["path"])
        return path if path.is_file() else None

    def read_bytes(self, upload_id):
        path = self.get_path(upload_id)
        if path is None:
            raise KeyError(upload_id)
        return path.read_bytes()
