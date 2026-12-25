import io
import zipfile

import pytest

from browse_code.upload_store import UploadStore


def test_saves_pdf_with_detected_mime_and_private_storage(tmp_path):
    store = UploadStore(tmp_path, max_file_size=1024)
    content = b"%PDF-1.7\nminimal test pdf"

    item = store.save("report.pdf", "application/pdf", content)

    assert item["name"] == "report.pdf"
    assert item["mime_type"] == "application/pdf"
    assert item["size"] == len(content)
    assert store.read_bytes(item["upload_id"]) == content
    assert str(tmp_path) not in str(item)


def test_saves_utf8_text_and_uses_detected_text_mime(tmp_path):
    store = UploadStore(tmp_path)

    item = store.save("notes.txt", "application/octet-stream", "Zażółć".encode("utf-8"))

    assert item["mime_type"] == "text/plain"
    assert store.read_bytes(item["upload_id"]) == "Zażółć".encode("utf-8")


def test_rejects_extension_content_mismatch(tmp_path):
    store = UploadStore(tmp_path)

    with pytest.raises(ValueError, match="INVALID_FILE_CONTENT"):
        store.save("fake.png", "image/png", b"this is not a PNG")


def test_rejects_unsupported_extensions(tmp_path):
    store = UploadStore(tmp_path)

    with pytest.raises(ValueError, match="UNSUPPORTED_FILE_TYPE"):
        store.save("payload.exe", "application/octet-stream", b"MZ")


def test_rejects_invalid_json_content(tmp_path):
    store = UploadStore(tmp_path)

    with pytest.raises(ValueError, match="INVALID_FILE_CONTENT"):
        store.save("data.json", "application/json", b"{not json}")


def test_rejects_files_over_the_configured_limit(tmp_path):
    store = UploadStore(tmp_path, max_file_size=4)

    with pytest.raises(ValueError, match="FILE_TOO_LARGE"):
        store.save("large.txt", "text/plain", b"12345")


def test_accepts_docx_only_when_office_container_has_expected_entry(tmp_path):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", "<document/>")

    store = UploadStore(tmp_path)
    item = store.save("brief.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer.getvalue())

    assert item["mime_type"] == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert store.read_bytes(item["upload_id"]) == buffer.getvalue()


def test_rejects_path_traversal_in_original_filename(tmp_path):
    store = UploadStore(tmp_path)
    item = store.save("../../notes.txt", "text/plain", b"safe")

    assert item["name"] == "notes.txt"
    assert store.read_bytes(item["upload_id"]) == b"safe"
