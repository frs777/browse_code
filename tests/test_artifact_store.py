from browse_code.artifact_store import ArtifactStore


def test_artifact_metadata_persists_and_can_be_filtered_by_command(tmp_path):
    creations = tmp_path / "agent-creations"
    creations.mkdir()
    image_path = creations / "generated_test.png"
    image_path.write_bytes(b"fake-png-content")

    store = ArtifactStore()
    artifact = store.register(
        workspace_root=tmp_path,
        file_path=image_path,
        mime_type="image/png",
        command_id="command-1",
        request_id="request-1",
    )

    assert artifact["artifact_id"]
    assert artifact["name"] == "generated_test.png"
    assert artifact["relative_path"] == "agent-creations/generated_test.png"
    assert artifact["command_id"] == "command-1"

    reloaded = ArtifactStore()
    assert reloaded.list(tmp_path, command_id="command-1") == [artifact]
    assert reloaded.get_path(tmp_path, artifact["artifact_id"]) == image_path


def test_artifact_store_rejects_files_outside_agent_creations(tmp_path):
    outside = tmp_path / "secret.txt"
    outside.write_text("not an artifact", encoding="utf-8")

    store = ArtifactStore()
    try:
        store.register(
            workspace_root=tmp_path,
            file_path=outside,
            mime_type="image/png",
        )
    except ValueError as error:
        assert str(error) == "ARTIFACT_PATH_OUTSIDE_CREATIONS"
    else:
        raise AssertionError("Expected artifact path validation to fail")


def test_artifact_store_ignores_metadata_when_artifact_file_is_missing(tmp_path):
    creations = tmp_path / "agent-creations"
    creations.mkdir()
    image_path = creations / "generated_test.png"
    image_path.write_bytes(b"png")

    store = ArtifactStore()
    artifact = store.register(
        workspace_root=tmp_path,
        file_path=image_path,
        mime_type="image/png",
    )
    image_path.unlink()

    assert store.list(tmp_path) == []
    assert store.get_path(tmp_path, artifact["artifact_id"]) is None
