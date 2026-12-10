"""A repository file whose size and SHA-256 are pinned is checked against both when its download finishes.

SDXL, Z-Image, LTX-2 and Wan pin the files their loads read. The listing a download starts from is read live, so a
file cut short or changed upstream since it was pinned would otherwise be kept and fail at load, or load other
weights than the ones the product was checked with. This runs the production download loop with the transfer
mocked: nothing is downloaded and no socket is opened.
"""
import ast
import json
import logging
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest import mock

SOURCE = Path(__file__).parents[1] / "src/server/diffuser.py"
sys.path.insert(0, str(SOURCE.parent))
TREE = ast.parse(SOURCE.read_text(encoding="utf-8"))
REPOS = ("SDXL_BASE_REPO", "SDXL_REFINER_REPO", "Z_REPO", "LTX2_REPO", "WAN_REPO")
MAPS = ("SDXL_BASE_PINNED_FILES", "SDXL_REFINER_PINNED_FILES", "Z_PINNED_FILES", "LTX2_PINNED_FILES",
        "WAN_PINNED_FILES", "LISTED_REPO_FILES", "PINNED_REPO_FILES", "HUB_REVISIONS", "VERIFIED_DIR")
HELPERS = ("_download_repo_files", "_hub_revision", "_write_verified_marker", "_verified_marker_path", "_verified_marker",
           "_weights_header_ok", "_gguf_lock")


class RepoFileDownloadTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.progress = []
        manager = mock.Mock()
        manager.update_progress.side_effect = lambda _pl, _tid, done, total: self.progress.append((done, total))
        self.env: Dict[str, Any] = dict(
            Path=Path, Dict=Dict, Any=Any, List=List, Optional=Optional, PipelineDownload=object, time=time, json=json,
            logger=logging.getLogger(__name__), download_manager=manager, _hf_token=lambda: None,
            hf_hub_url=lambda repo_id, filename, revision=None, **_: f"https://example.test/{repo_id}/{revision}/{filename}",
            repo_local_dir=lambda repo_id: self.root / repo_id.replace("/", "--"),
            _is_valid_safetensors=lambda _path: True, _is_valid_gguf=lambda _path: True,
            threading=threading, _GGUF_LOCKS={}, _GGUF_LOCKS_GUARD=threading.Lock(),
        )
        nodes = [node for node in TREE.body if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
                 and node.targets[0].id in (*REPOS, *MAPS)]
        nodes.extend(node for node in TREE.body if isinstance(node, ast.FunctionDef) and node.name in HELPERS)
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), "exec"), self.env)
        self.pipeline = mock.Mock(cancelled=False)

    def run_download(self, repo_id, manifest, transfer, verify, **options):
        self.streaming(transfer)
        with mock.patch.dict(sys.modules, {"video_enhance": mock.Mock(verify_asset=verify)}):
            self.env["_download_repo_files"](self.pipeline, "task", repo_id, manifest, **options)

    def streaming(self, transfer):
        def stream(url, dest, finish=None, **kwargs):
            # As _stream_download does: the bytes land in the .part, which is checked before it takes its name.
            part = dest.with_suffix(dest.suffix + ".part")
            transfer(url, part, **kwargs)
            if finish:
                try:
                    finish(part)
                except Exception:
                    part.unlink(missing_ok=True)
                    raise
            part.replace(dest)
        self.env["_stream_download"] = mock.Mock(side_effect=stream)

    @staticmethod
    def sparse(size):
        def write(_url, dest, **_):
            with open(dest, "wb") as stream:
                stream.truncate(size)
        return write

    def test_a_download_started_again_waits_for_the_cancelled_one_on_the_same_file(self):
        # A cancelled download can still be writing a file's .part, or checking it, when the owner starts it again:
        # the new one waits for it to let go, instead of writing into the same .part beside it, or clearing the
        # folder it writes in, which holds only an empty .part at first.
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, _sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        release, events = threading.Event(), []

        def transfer(_url, dest, **_):
            first = not events
            events.append("start")
            if first:
                release.wait(5)
            with open(dest, "wb") as stream:
                stream.truncate(size)
            events.append("end")
        self.streaming(transfer)
        download, manifest = self.env["_download_repo_files"], [{"path": path, "size": size}]
        with mock.patch.dict(sys.modules, {"video_enhance": mock.Mock(verify_asset=mock.Mock())}):
            old = threading.Thread(target=download, args=(self.pipeline, "old", repo_id, manifest))
            again = threading.Thread(target=download, args=(mock.Mock(cancelled=False), "again", repo_id, manifest))
            old.start()
            try:
                for _ in range(500):
                    if events:
                        break
                    time.sleep(0.01)
                again.start()
                again.join(0.3)
                self.assertEqual(events, ["start"], "the second waited for the first to let go")
            finally:
                release.set()
                old.join(5)
                if again.is_alive() or again.ident:
                    again.join(5)
        self.assertEqual(events, ["start", "end"], "and found the file it finished: nothing was fetched twice")

    def test_every_repository_with_pinned_files_is_checked(self):
        pinned = self.env["PINNED_REPO_FILES"]
        # The five whose loads are held to exact files, and every listed repository with a large file to check.
        listed = {repo for repo, files in self.env["LISTED_REPO_FILES"].items() if any(sha for _, sha in files.values())}
        self.assertEqual(sorted(pinned), sorted({*(self.env[name] for name in REPOS), *listed}))
        self.assertIn("Qwen/Qwen3.6-27B", pinned, "a fine-tune's shards are checked when they arrive")
        for repo_id, files in pinned.items():
            for path, (size, sha256) in files.items():
                self.assertGreater(size, 0, f"{repo_id}/{path}")
                self.assertRegex(sha256, r"^[0-9a-f]{64}$", f"{repo_id}/{path}")

    def test_a_finished_file_is_checked_against_its_pinned_digest(self):
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        verify = mock.Mock()
        self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), verify)
        dest = self.env["repo_local_dir"](repo_id) / path
        # Checked while still the .part: only checked bytes take the final name, and a crash leaves a .part.
        verify.assert_called_once_with(dest.with_suffix(dest.suffix + ".part"), sha256)
        self.assertEqual(dest.stat().st_size, size)
        self.assertEqual(self.env["_verified_marker"](dest, self.env["repo_local_dir"](repo_id))["sha256"], sha256,
                         "the marker written for the .part is the final file's")

    def test_a_file_with_other_bytes_is_removed_and_the_download_fails(self):
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, _sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        verify = mock.Mock(side_effect=ValueError("failed integrity verification"))
        with self.assertRaisesRegex(ValueError, "does not match its published SHA-256"):
            self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), verify)
        dest = self.env["repo_local_dir"](repo_id) / path
        self.assertFalse(dest.exists())
        self.assertFalse(dest.with_suffix(dest.suffix + ".part").exists(), "refused bytes are not resumed")

    def test_the_pinned_size_counts_whatever_the_listing_says(self):
        # A listing read from a changed upstream may give another size: the pinned one is the file the product reads.
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, _sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        with self.assertRaisesRegex(ValueError, f"expected {size}"):
            self.run_download(repo_id, [{"path": path, "size": 1024}], self.sparse(1024), mock.Mock())
        self.assertEqual(self.progress[0], (0, size))

    def test_a_file_nothing_pins_keeps_the_size_and_format_checks_only(self):
        repo_id = self.env["SDXL_REFINER_REPO"]
        verify = mock.Mock()
        self.run_download(repo_id, [{"path": "model_index.json", "size": 609}], self.sparse(609), verify)
        verify.assert_not_called()

    def test_every_file_is_fetched_at_the_repository_s_pinned_commit(self):
        # A moving branch can serve other bytes than were pinned; the commit serves the pinned ones.
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, _sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), mock.Mock())
        url = self.env["_stream_download"].call_args.args[0]
        self.assertEqual(url, f"https://example.test/{repo_id}/{self.env['HUB_REVISIONS'][repo_id]}/{path}")
        self.assertRegex(self.env["HUB_REVISIONS"][repo_id], r"^[0-9a-f]{40}$")

    def test_a_verified_file_leaves_a_marker_its_later_checks_read(self):
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), mock.Mock())
        root = self.env["repo_local_dir"](repo_id)
        marker = self.env["_verified_marker"](root / path, root)
        self.assertEqual(marker["sha256"], sha256)
        self.assertEqual(marker["revision"], self.env["HUB_REVISIONS"][repo_id])
        self.assertEqual(marker["size"], size)
        self.assertTrue(str(self.env["_verified_marker_path"](root / path, root)).startswith(str(root / ".verified")),
                        "kept in a hidden folder no loader reads")
        # A file changed since it was verified no longer matches its marker.
        with open(root / path, "r+b") as stream:
            stream.truncate(size - 1)
        self.assertIsNone(self.env["_verified_marker"](root / path, root))

    def test_a_file_that_fails_its_check_leaves_no_marker(self):
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, _sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        with self.assertRaises(ValueError):
            self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size),
                              mock.Mock(side_effect=ValueError("failed integrity verification")))
        root = self.env["repo_local_dir"](repo_id)
        self.assertFalse((root / ".verified").exists())

    def test_the_owners_copy_from_another_revision_is_kept_while_the_rest_downloads(self):
        # Readiness counts it usable: fetching the missing files never downloads over it unasked.
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, _sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        root = self.env["repo_local_dir"](repo_id)
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        with open(root / path, "wb") as stream:
            stream.truncate(size - 4096)
        verify = mock.Mock()
        self.run_download(repo_id, [{"path": path, "size": size}, {"path": "model_index.json", "size": 609}],
                          self.sparse(609), verify)
        fetched = [call.args[1] for call in self.env["_stream_download"].call_args_list]
        self.assertEqual(fetched, [root / "model_index.json"])
        self.assertEqual((root / path).stat().st_size, size - 4096)
        verify.assert_not_called()

    def test_an_update_replaces_the_owners_copy_from_another_revision(self):
        # Asked for, the optional update fetches the pinned upload over the owner's copy and checks it.
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        root = self.env["repo_local_dir"](repo_id)
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        with open(root / path, "wb") as stream:
            stream.truncate(size - 4096)
        verify = mock.Mock()
        self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), verify, update=True)
        fetched = [call.args[1] for call in self.env["_stream_download"].call_args_list]
        self.assertEqual(fetched, [root / path])
        verify.assert_called_once_with(root / (path + ".part"), sha256)
        self.assertEqual((root / path).stat().st_size, size)

    def test_a_damaged_file_at_its_pinned_size_is_downloaded_again(self):
        # Verify found other bytes at the pinned size: damage, never another revision. The download replaces it
        # instead of keeping it for its size, and checks the new bytes.
        repo_id = self.env["SDXL_REFINER_REPO"]
        (path, (size, sha256)), = self.env["SDXL_REFINER_PINNED_FILES"].items()
        root = self.env["repo_local_dir"](repo_id)
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        with open(root / path, "wb") as stream:
            stream.truncate(size)
        self.env["_write_verified_marker"](root / path, root, "0" * 64)
        verify = mock.Mock()
        self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), verify)
        fetched = [call.args[1] for call in self.env["_stream_download"].call_args_list]
        self.assertEqual(fetched, [root / path])
        verify.assert_called_once_with(root / (path + ".part"), sha256)
        self.assertEqual(self.env["_verified_marker"](root / path, root)["sha256"], sha256)
        # A file at its pinned size whose marker agrees is kept, unread.
        self.run_download(repo_id, [{"path": path, "size": size}], self.sparse(size), verify)
        self.assertEqual(self.env["_stream_download"].call_count, 0)


if __name__ == "__main__":
    unittest.main()
