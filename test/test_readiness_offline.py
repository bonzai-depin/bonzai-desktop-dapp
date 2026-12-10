"""Readiness and Download Required never reach the network.

The screens ask /pipelines/plan what a model needs before anything downloads. That answer is read from
this device and the sizes pinned in diffuser.py: an unknown size stays unknown, and a pinned SHA-256
checks the file. A size probe on every visit would announce to a server which models a person is
looking at, and fail offline. This asks the plan for every pipeline it knows, with nothing on disk,
and fails on any request or connection.
"""
import ast
import builtins
import hashlib
import json
import os
import re
import math
import shutil
import socket
import sys
import tempfile
import threading
import time
import unittest
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
TREE = ast.parse((ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8"))
READINESS = ("pipelines_plan", "_cached_plan_for", "_plan_for", "_sf", "_spacy_wheel_entry", "_ltx2_i2v_lora_entry",
             "_expected_size", "_single_file_status", "_cached_repo_readiness", "_repo_readiness", "_repo_completeness", "_pinned_repo_file_state",
             "_has_any_weights", "_tokenizer_ok", "_nonzero", "_is_valid_safetensors", "_is_valid_gguf",
             "repo_local_dir", "normalize_model_filename", "_json_sanitize", "_download_need", "_free_bytes",
             "_start_prefetch_pipeline", "_ensure_files_present_or_start", "_ltx2_i2v_lora_path", "_hub_cache_copy", "_hub_cache_marker",
             "_pinned_hub_url", "_hub_revision", "_list_required_remote_files", "_verified_marker", "_pinned_bytes_damaged",
             "_verified_marker_path", "_write_verified_marker", "_optional_updates", "_record_digest", "_url_revision", "_listed_bytes",
             "pipelines_verify", "pipelines_verify_status", "_verify_items", "_run_verify", "_verify_snapshot", "_weights_header_ok",
             "_repo_pinned_files", "_named")


def plan_names() -> List[str]:
    """Every pipeline name `_plan_for` answers for, from its own comparisons."""
    plan = next(n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name == "_plan_for")
    names = []
    for node in ast.walk(plan):
        if isinstance(node, ast.Compare) and isinstance(node.left, ast.Name) and node.left.id == "pipeline":
            for right in node.comparators:
                values = right.elts if isinstance(right, ast.Tuple) else [right]
                names += [v.value for v in values if isinstance(v, ast.Constant) and isinstance(v.value, str)]
    return sorted(set(names))


class OfflineScope(unittest.TestCase):
    """The readiness code of diffuser.py with a recording network and an empty model directory."""

    def setUp(self):
        from flask import Flask, jsonify, request
        import kokoro_assets
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.models = Path(folder.name)
        self.app = Flask(__name__)
        self.requests = mock.Mock(name="requests")
        self.hub = mock.Mock(name="HfApi")
        self.connections = []
        scope: Dict[str, Any] = {}
        for node in TREE.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                try:
                    scope[node.targets[0].id] = ast.literal_eval(node.value)
                except ValueError:
                    pass
        scope.update({k: getattr(kokoro_assets, k) for k in dir(kokoro_assets) if k.isupper()})
        # Built from the tables above, as diffuser.py builds it: the pinned files readiness, Verify and a download read.
        pinned = next(n for n in TREE.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "PINNED_REPO_FILES")
        exec(compile(ast.Module(body=[pinned], type_ignores=[]), "diffuser", "exec"), scope)
        import finger_frame_workflow
        scope.update(HAND_LANDMARKER_FILE=finger_frame_workflow.HAND_LANDMARKER_FILE,
                     HAND_LANDMARKER_URL=finger_frame_workflow.HAND_LANDMARKER_URL)
        scope.update(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.models, Path=Path, math=math, time=time, re=re, json=json,
            threading=threading, _VERIFY_LOCK=threading.Lock(),
            hashlib=hashlib,
            shutil=shutil, download_manager=mock.Mock(pipelines={}, **{"new_or_active.side_effect": AssertionError(
                "a download that cannot fit was started")}),
            datetime=datetime, date=date, Decimal=Decimal, Any=Any, Dict=Dict, List=List, Optional=Optional, Tuple=Tuple,
            requests=self.requests, HfApi=self.hub, hf_hub_download=self.hub, _hf_token=lambda: None,
            _plan_cache={}, _readiness_cache={}, _READINESS_TTL=30, _safetensors_open=None, logger=mock.Mock(),
            kokoro_tagger_installed=kokoro_assets.spacy_model_installed,
            kokoro_missing_files=kokoro_assets.missing_repo_files, kokoro_repo_files=kokoro_assets.repo_files,
        )
        found = {n.name: n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name in READINESS}
        self.assertEqual(sorted(found), sorted(READINESS))
        specs = [n for n in TREE.body if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)
                 and n.targets[0].id in ("REPO_SPECS", "DEFAULT_SPEC")]
        body = specs + [found[name] for name in READINESS]
        # Constants built at import time from other modules: a stand-in no file or repository is named.
        for node in body:
            for name in ast.walk(node):
                if isinstance(name, ast.Name) and isinstance(name.ctx, ast.Load) and name.id not in scope \
                        and not hasattr(builtins, name.id) and name.id not in found:
                    scope[name.id] = f"unresolved-{name.id.lower()}"
        exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), scope)
        self.scope = scope

        def connect(_socket, address):
            self.connections.append(address)
            raise OSError("no network in this test")
        # An empty Hugging Face cache: what an earlier install left there is not this test's business.
        import huggingface_hub.constants as hub_constants
        hub = tempfile.TemporaryDirectory()
        self.addCleanup(hub.cleanup)
        for patcher in (mock.patch.object(socket.socket, "connect", connect),
                        mock.patch.dict("os.environ", {"HF_HUB_CACHE": hub.name, "HF_HOME": hub.name}),
                        mock.patch.object(hub_constants, "HF_HUB_CACHE", hub.name)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def assertOffline(self):
        self.assertEqual(self.requests.mock_calls, [], "readiness sent a request")
        self.assertEqual(self.hub.mock_calls, [], "readiness asked the Hub")
        self.assertEqual(self.connections, [], "readiness opened a connection")


class ReadinessOfflineTest(OfflineScope):
    def test_the_scan_knows_the_plans(self):
        names = plan_names()
        for expected in ("audio_quality_persona", "video_fast", "video_quality", "video_enhance_realesrgan"):
            self.assertIn(expected, names)

    def test_no_plan_reaches_the_network(self):
        for name in plan_names():
            for deep in (False, True):
                with self.subTest(pipeline=name, deep_validate=deep):
                    response = self.client.post("/pipelines/plan", json={"pipeline": name, "deep_validate": deep})
                    self.assertEqual(response.status_code, 200, response.json)
                    self.assertFalse(response.json["ok"], "nothing is on disk, so nothing is ready")
        self.assertOffline()

    def test_a_persona_voice_without_the_tagger_lists_it_without_asking_its_size(self):
        self.scope["kokoro_tagger_installed"] = lambda _models: False
        response = self.client.post("/pipelines/plan", json={"pipeline": "audio_quality_persona"})
        wheel = [f for f in response.json["required_files"] if f["name"] == self.scope["SPACY_WHEEL_FILE"]]
        self.assertEqual(len(wheel), 1, response.json)
        self.assertEqual(wheel[0]["expected_size"], self.scope["SPACY_WHEEL_SIZE"])
        self.assertFalse(wheel[0]["exists"])
        self.assertOffline()

    def test_every_download_a_route_starts_has_a_plan(self):
        # A route asked to download what it lacks starts the plan it names: a name no plan answers to
        # raised instead, and the generation failed before anything downloaded.
        names = set(plan_names())
        calls = [call for call in ast.walk(TREE) if isinstance(call, ast.Call) and isinstance(call.func, ast.Name)
                 and call.func.id in ("_start_prefetch_pipeline", "_ensure_files_present_or_start") and call.args]
        # A route that picks its plan by mode names each one: both are checked.
        started = [(call.lineno, arg.value) for call in calls
                   for arg in ((call.args[0].body, call.args[0].orelse) if isinstance(call.args[0], ast.IfExp) else (call.args[0],))
                   if isinstance(arg, ast.Constant)]
        self.assertGreaterEqual(len(started), 10)
        self.assertIn("sdxl", [name for _, name in started])
        for line, name in started:
            with self.subTest(line=line):
                self.assertIn(name, names)

    def test_every_download_is_pinned_to_a_commit(self):
        # A moving branch can serve other bytes than the sizes and digests pinned here, and the download then fails
        # its check (the Z-Image GGUF was replaced upstream after it was pinned). A commit serves the pinned bytes.
        revisions = self.scope["HUB_REVISIONS"]
        for name in plan_names():
            plan = self.scope["_cached_plan_for"](name)
            for repo in plan["repos_to_fetch"]:
                with self.subTest(pipeline=name, repo=repo):
                    self.assertRegex(revisions.get(repo, ""), r"^[0-9a-f]{40}$")
            for entry in plan["single_files"]:
                url = entry.get("url") or ""
                with self.subTest(pipeline=name, file=entry["name"]):
                    self.assertNotIn("/resolve/main/", url)
                    if url.startswith("https://huggingface.co/"):
                        self.assertRegex(url, r"/resolve/[0-9a-f]{40}/")
        self.assertOffline()

    def test_a_repository_is_listed_at_its_pinned_commit(self):
        api = self.hub.return_value
        api.list_repo_tree.return_value = [mock.Mock(path="transformer/config.json", size=10)]
        repo = "Lightricks/LTX-2"
        self.scope["_list_required_remote_files"](repo)
        self.assertEqual(api.list_repo_tree.call_args.kwargs["revision"], self.scope["HUB_REVISIONS"][repo])

    def test_image_quality_asks_only_for_the_transformer_it_reads(self):
        # /image/quality reads the local checkpoint when there is one: the GGUF is not needed then.
        names = lambda: [f["name"] for f in self.scope["_cached_plan_for"]("image_quality")["single_files"]]
        self.assertEqual(names(), [self.scope["Z_GGUF_NAME"]])
        (self.models / self.scope["Z_LOCAL_CHECKPOINT_NAME"]).write_bytes(b"weights")
        self.assertEqual(names(), [self.scope["Z_LOCAL_CHECKPOINT_NAME"]])
        self.assertOffline()

    def test_pinned_files_show_their_sizes_before_anything_downloads(self):
        sizes = {}
        for name in ("video_fast", "video_enhance_realesrgan"):
            for entry in self.client.post("/pipelines/plan", json={"pipeline": name}).json["required_files"]:
                sizes[entry["name"]] = entry["expected_size"]
        self.assertEqual(sizes[self.scope["LTX2_I2V_LORA_NAME"]], self.scope["LTX2_I2V_LORA_SIZE"])
        self.assertEqual(sizes[self.scope["ESRGAN_X4_NAME"]], self.scope["ESRGAN_X4_SIZE"])
        self.assertEqual(sizes[self.scope["ESRGAN_X4_ANIME_NAME"]], self.scope["ESRGAN_X4_ANIME_SIZE"])
        self.assertOffline()


    def test_every_file_a_plan_downloads_has_a_pinned_size(self):
        # Without one, Download Required shows "At least" and the space check cannot refuse a download that will
        # not fit; and a truncated copy of the file would pass for the model.
        unpinned = {}
        for name in plan_names():
            for entry in self.scope["_cached_plan_for"](name)["single_files"]:
                if not int(entry.get("size") or 0):
                    unpinned.setdefault(entry["name"], []).append(name)
        self.assertEqual(unpinned, {})
        self.assertOffline()

    def test_the_files_pinned_from_one_head_carry_their_digest(self):
        # The Hub publishes each file's SHA-256: a file replaced or cut short is a download requirement, not a run
        # that fails. The hand-tracking model's storage publishes no SHA-256, so it is checked by its size.
        files = {entry["name"]: entry for name in ("image_standard", "image_turbo", "vision", "hand_tracking")
                 for entry in self.scope["_cached_plan_for"](name)["single_files"]}
        for name in ("QWEN_IMAGE_21_GGUF_NAME", "QWEN_IMAGE_21_TURBO_GGUF_NAME", "VISION_GGUF_NAME", "VISION_MMPROJ_NAME"):
            entry = files[self.scope[name]]
            self.assertEqual(entry["sha256"], self.scope["EXPECTED_SHA256"][self.scope[name]], name)
            self.assertRegex(entry["sha256"], r"^[0-9a-f]{64}$")
            self.assertGreater(entry["size"], 100_000_000, name)
        hand = files[self.scope["HAND_LANDMARKER_FILE"]]
        self.assertEqual(hand["size"], 7_819_105)
        self.assertNotIn("sha256", hand)
        self.assertOffline()

    # The owner's copy. Readiness never hashes gigabytes: a digest is checked when a download completes, and on
    # Verify, and leaves a marker read here. A file at its final name whose format reads is the owner's. At its pinned
    # size it is ready; at another size, or verified against another digest, it is another revision's upload, usable
    # and offered as an optional update. Only a missing file, one cut short (a .part, or smaller than every size known
    # for it), or one that does not read is missing.
    def write(self, name, size, magic=b"GGUF"):
        path = self.models / name
        with open(path, "wb") as stream:
            stream.write(magic)
            stream.truncate(size)
        return path

    def status(self, name):
        return self.scope["_single_file_status"](self.scope["_sf"](name, ""))

    def test_an_existing_file_of_the_right_size_without_a_marker_is_ready_without_being_hashed(self):
        name = self.scope["VISION_MMPROJ_NAME"]
        self.write(name, self.scope["EXPECTED_SIZES"][name])
        verify = mock.Mock(side_effect=AssertionError("readiness hashed a file"))
        with mock.patch.dict(sys.modules, {"video_enhance": mock.Mock(verify_asset=verify)}):
            status = self.status(name)
        verify.assert_not_called()
        self.assertEqual((status["ok"], status["other_revision"], status["verified"]), (True, False, False))
        self.assertOffline()

    def test_a_file_of_another_size_is_the_owners_copy_and_an_optional_update(self):
        names = self.scope["VISION_GGUF_NAME"], self.scope["VISION_MMPROJ_NAME"]
        self.write(names[0], self.scope["EXPECTED_SIZES"][names[0]])
        self.write(names[1], self.scope["EXPECTED_SIZES"][names[1]] + 4096)
        status = self.status(names[1])
        self.assertTrue(status["ok"], "usable as it is")
        self.assertTrue(status["other_revision"])
        self.assertEqual(status["remaining_bytes"], 0)
        plan = self.client.post("/pipelines/plan", json={"pipeline": "vision"}).json
        self.assertTrue(plan["ok"], "nothing is missing, so nothing blocks")
        self.assertEqual(plan["download_bytes"], 0)
        self.assertEqual(plan["updates"], [{"name": names[1], "bytes": self.scope["EXPECTED_SIZES"][names[1]],
                                            "reason": "other_revision"}])
        self.assertOffline()

    def test_an_update_is_asked_for_and_must_fit_beside_the_owners_copy(self):
        # A plain download never replaces the owner's copy, so it needs nothing here. The update writes the pinned
        # upload beside that copy before replacing it: all of it must fit, or it is refused before it starts.
        names = self.scope["VISION_GGUF_NAME"], self.scope["VISION_MMPROJ_NAME"]
        self.write(names[0], self.scope["EXPECTED_SIZES"][names[0]])
        self.write(names[1], self.scope["EXPECTED_SIZES"][names[1]] + 4096)

        class Started(Exception):
            pass
        self.scope["download_manager"].new_or_active.side_effect = Started
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=1)):
            with self.assertRaises(Started, msg="nothing is missing, so a plain download fits"):
                self.scope["_start_prefetch_pipeline"]("vision")
            started = self.scope["_start_prefetch_pipeline"]("vision", update=True)
        self.assertEqual(started["http_status"], 507)
        self.assertEqual(started["json"]["download_bytes"], self.scope["EXPECTED_SIZES"][names[1]])
        self.assertOffline()

    def test_a_file_at_a_size_it_had_at_an_earlier_pin_is_that_revisions_upload(self):
        # Installs hold the 5.0 GB Z-Image GGUF that unsloth replaced with a 3.85 GB one.
        name = self.scope["Z_GGUF_NAME"]
        self.write(name, self.scope["PREVIOUS_SIZES"][name][0])
        status = self.status(name)
        self.assertEqual((status["ok"], status["other_revision"]), (True, True))
        self.assertGreater(status["size_on_disk"], self.scope["EXPECTED_SIZES"][name])
        self.assertOffline()

    def test_a_file_smaller_than_every_size_known_for_it_is_cut_short(self):
        name = self.scope["Z_GGUF_NAME"]
        self.write(name, self.scope["EXPECTED_SIZES"][name] - 4096)
        status = self.status(name)
        self.assertFalse(status["ok"])
        self.assertFalse(status["other_revision"])
        self.assertTrue(status["reason"].startswith("incomplete:"))
        self.assertEqual(status["remaining_bytes"], self.scope["EXPECTED_SIZES"][name], "downloaded again whole")
        self.assertOffline()

    def test_a_part_larger_than_its_file_counts_for_nothing(self):
        # The download deletes it and starts that file again, so readiness never says nothing is left to fetch.
        name = self.scope["VISION_MMPROJ_NAME"]
        size = self.scope["EXPECTED_SIZES"][name]
        part = self.models / (name + ".part")
        part.parent.mkdir(parents=True, exist_ok=True)
        with open(part, "wb") as handle:
            handle.truncate(size + 4096)
        self.assertEqual(self.status(name)["remaining_bytes"], size)
        repo = "test/oversized-part"
        with mock.patch.dict(self.scope["REPO_SPECS"], {repo: {"file_sizes": {"a.safetensors": 100}}}):
            root = self.scope["repo_local_dir"](repo)
            root.mkdir(parents=True)
            (root / "a.safetensors.part").write_bytes(b"x" * 150)
            self.assertEqual(self.scope["_repo_completeness"](repo)["bytes"], 100)
            (root / "a.safetensors.part").write_bytes(b"x" * 40)
            self.assertEqual(self.scope["_repo_completeness"](repo)["bytes"], 60, "a part that fits is resumed")
        self.assertOffline()

    def test_a_file_that_does_not_read_is_missing(self):
        name = self.scope["VISION_MMPROJ_NAME"]
        self.write(name, self.scope["EXPECTED_SIZES"][name], magic=b"<htm")
        status = self.status(name)
        self.assertFalse(status["ok"])
        self.assertEqual(status["reason"], "invalid_file_format")
        self.assertEqual(status["remaining_bytes"], self.scope["EXPECTED_SIZES"][name])
        self.assertOffline()

    def test_a_marker_says_which_upload_a_file_is(self):
        name = self.scope["VISION_MMPROJ_NAME"]
        path = self.write(name, self.scope["EXPECTED_SIZES"][name])
        self.scope["_write_verified_marker"](path, self.models, self.scope["EXPECTED_SHA256"][name])
        self.assertTrue(self.status(name)["verified"])
        self.scope["_write_verified_marker"](path, self.models, "0" * 64)
        status = self.status(name)
        # At its pinned size, from a pinned commit, other bytes are damage, never another upload: downloaded again.
        self.assertEqual((status["ok"], status["verified"], status["other_revision"], status["damaged"]), (False, False, False, True))
        self.assertEqual(status["reason"], "digest_mismatch")
        self.assertEqual(status["remaining_bytes"], self.scope["EXPECTED_SIZES"][name])
        self.assertOffline()

    def test_a_repository_file_of_another_size_is_an_update_and_a_missing_one_is_missing(self):
        repo = "test/owner-copy"
        spec = {"file_sizes": {"a.safetensors": 100, "b.safetensors": 50}}
        with mock.patch.dict(self.scope["REPO_SPECS"], {repo: spec}):
            root = self.scope["repo_local_dir"](repo)
            root.mkdir(parents=True)
            (root / "a.safetensors").write_bytes(b"x" * 90)
            report = self.scope["_repo_completeness"](repo)
            self.assertEqual(report["missing"], ["b.safetensors"])
            self.assertEqual(report["bytes"], 50, "the update is not required, so it is not counted")
            self.assertEqual(report["updates"], [{"name": "a.safetensors", "bytes": 100, "reason": "other_revision"}])
            (root / "b.safetensors").write_bytes(b"y" * 50)
            report = self.scope["_repo_completeness"](repo)
            self.assertTrue(report["ok"])
            self.assertFalse(report["damaged"])
            self.assertEqual(report["updates"], [{"name": "a.safetensors", "bytes": 100, "reason": "other_revision"}])
        self.assertOffline()

    def test_a_pinned_weights_file_whose_header_does_not_read_is_damaged_at_any_size(self):
        # Readiness reads the header of every pinned safetensors and GGUF file: cheap, and it finds damage a size
        # cannot. A GGUF at its pinned size without its magic is downloaded again.
        repo = "test/damaged-header"
        spec = {"file_sizes": {"a.gguf": 100, "b.gguf": 60}}
        with mock.patch.dict(self.scope["REPO_SPECS"], {repo: spec}):
            root = self.scope["repo_local_dir"](repo)
            root.mkdir(parents=True)
            (root / "a.gguf").write_bytes(b"<htm" + b"x" * 96)
            (root / "b.gguf").write_bytes(b"GGUF" + b"y" * 76)
            report = self.scope["_repo_completeness"](repo)
            self.assertEqual(report["missing"], ["a.gguf (damaged)"])
            self.assertTrue(report["damaged"], "the card says why it downloads the file again")
            self.assertEqual(report["bytes"], 100)
            self.assertEqual(report["updates"], [{"name": "b.gguf", "bytes": 60, "reason": "other_revision"}],
                             "a header that reads at another size is another revision")
        self.assertOffline()

    def test_a_folder_holding_every_pinned_file_but_its_tokenizer_needs_the_tokenizers_bytes(self):
        # The card and the server agree: a folder the server finds missing is never "nothing to download". What
        # it lacks counts at its listed size, and what has no listed size makes the size unknown, never 0.
        repo = "test/tokenizer-less"
        spec = {"file_sizes": {"model.safetensors": 100}, "must_tokenizers": ["tokenizer"]}
        listed = {"model.safetensors": (100, None), "tokenizer/tokenizer.json": (30, None),
                  "tokenizer/tokenizer_config.json": (5, None)}
        with mock.patch.dict(self.scope["REPO_SPECS"], {repo: spec}), \
                mock.patch.dict(self.scope["LISTED_REPO_FILES"], {repo: listed}):
            root = self.scope["repo_local_dir"](repo)
            self.assertEqual(self.scope["_repo_completeness"](repo)["bytes"], 135, "nothing held: the weights and the tokenizer")
            root.mkdir(parents=True)
            (root / "model.safetensors.part").write_bytes(b"x" * 40)
            self.assertEqual(self.scope["_repo_completeness"](repo)["bytes"], 95, "a resumed download counts the same files")
            (root / "model.safetensors.part").unlink()
            (root / "model.safetensors").write_bytes(b"x" * 100)
            report = self.scope["_repo_completeness"](repo)
            self.assertEqual(report["missing"], ["tokenizer (tokenizer files)"])
            self.assertEqual(report["bytes"], 35)
            (root / "tokenizer").mkdir()
            (root / "tokenizer" / "tokenizer_config.json").write_bytes(b"y" * 5)
            self.assertEqual(self.scope["_repo_completeness"](repo)["bytes"], 30, "only what is not held")
            with mock.patch.dict(self.scope["LISTED_REPO_FILES"], {repo: {"model.safetensors": (100, None)}}):
                self.assertIsNone(self.scope["_repo_completeness"](repo)["bytes"], "no listing: unknown, not 0")
            (root / "tokenizer" / "tokenizer.json").write_bytes(b"z" * 30)
            report = self.scope["_repo_completeness"](repo)
            self.assertTrue(report["ok"])
            self.assertEqual(report["bytes"], 0)
        # The plan's total reads a missing repository's 0 as the card does: not known, never a known nothing.
        for bytes_ in (0, None):
            self.assertFalse(self.scope["_download_need"]([{"repo": repo, "ok": False, "bytes": bytes_}], [])["download_bytes_known"])
        self.assertOffline()

    def test_every_file_readiness_requires_next_to_pinned_weights_has_a_size(self):
        # A repository with pinned weights sizes each config, index and tokenizer file its readiness requires, so a
        # folder lacking one is counted, never unknown or nothing.
        unsized = []
        for repo, spec in self.scope["REPO_SPECS"].items():
            pinned = spec.get("file_sizes")
            if not pinned:
                continue
            sizes = {**self.scope["REQUIRED_FILE_SIZES"].get(repo, {}), **self.scope["LISTED_REPO_FILES"].get(repo, {}), **pinned}
            unsized += [f"{repo}: {name}" for name in spec.get("must_files", []) if name not in sizes]
            unsized += [f"{repo}: {tok}/" for tok in spec.get("must_tokenizers", [])
                        if not any(name.startswith(f"{tok}/") for name in sizes)]
        self.assertEqual(unsized, [])

class DownloadNeedTest(OfflineScope):
    """Before anything downloads, the screen knows how much it takes and whether it fits."""

    def plan(self, name):
        return self.client.post("/pipelines/plan", json={"pipeline": name}).json

    def test_the_video_model_shows_its_whole_size_before_it_downloads(self):
        data = self.plan("video_fast")
        # The weights and the configs, index and tokenizer files that come with them.
        pinned = sum(size for size, _ in self.scope["LTX2_PINNED_FILES"].values()) \
            + sum(self.scope["REQUIRED_FILE_SIZES"]["Lightricks/LTX-2"].values())
        files = self.scope["EXPECTED_SIZES"][self.scope["LTX2_GGUF_NAME"]] + self.scope["LTX2_I2V_LORA_SIZE"]
        self.assertEqual(data["download_bytes"], pinned + files)
        self.assertTrue(data["download_bytes_known"])
        self.assertGreater(data["download_bytes"], 60e9)
        ltx = next(r for r in data["repos"] if r["repo"] == "Lightricks/LTX-2")
        self.assertEqual(ltx["bytes"], pinned)
        self.assertEqual(data["free_bytes"], shutil.disk_usage(self.models).free)
        self.assertOffline()

    def test_every_repository_a_plan_fetches_is_sized_before_it_downloads(self):
        # An unsized repository once counted as nothing: with 1 byte free, music's 11.1 GB was not refused.
        for name in plan_names():
            with self.subTest(pipeline=name):
                data = self.plan(name)
                self.assertTrue(data["download_bytes_known"], f"{name} has a repository or file of unknown size")
        music = self.plan("music")
        self.assertGreater(music["download_bytes"], 11_000_000_000)
        self.assertOffline()

    def test_something_of_unknown_size_makes_the_total_a_lower_bound(self):
        need = self.scope["_download_need"]([{"ok": False, "bytes": None}, {"ok": False, "bytes": 5}], [])
        self.assertEqual((need["download_bytes"], need["download_bytes_known"]), (5, False))

    def test_a_download_that_cannot_fit_is_refused_before_it_starts(self):
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10_000_000_000)):
            started = self.scope["_start_prefetch_pipeline"]("video_fast")
        self.assertEqual(started["http_status"], 507)
        self.assertEqual(started["json"]["error"], "insufficient_space")
        self.assertEqual(started["json"]["free_bytes"], 10_000_000_000)
        self.assertGreater(started["json"]["download_bytes"], started["json"]["free_bytes"])
        self.scope["download_manager"].new_or_active.assert_not_called()
        self.assertOffline()

    def test_a_resumed_download_needs_only_what_it_has_not_got(self):
        # A restart resumes each file from its .part. Those bytes already left the free space, so counting the
        # whole pinned size again would refuse a resume that fits. The .part files here are sparse: no disk used.
        full = self.plan("video_fast")
        ltx = self.scope["REPO_SPECS"]["Lightricks/LTX-2"]["file_sizes"]
        name, size = max(ltx.items(), key=lambda item: item[1])
        repo_part = self.scope["repo_local_dir"]("Lightricks/LTX-2") / (name + ".part")
        gguf = self.scope["LTX2_GGUF_NAME"]
        gguf_size = self.scope["EXPECTED_SIZES"][gguf]
        gguf_part = self.models / (gguf + ".part")
        for part, length in ((repo_part, size - 1_000_000), (gguf_part, gguf_size - 2_000_000)):
            part.parent.mkdir(parents=True, exist_ok=True)
            with open(part, "wb") as handle:
                handle.truncate(length)
        self.scope["_readiness_cache"].clear()
        self.scope["_plan_cache"].clear()
        resumed = self.plan("video_fast")
        held = (size - 1_000_000) + (gguf_size - 2_000_000)
        self.assertEqual(resumed["download_bytes"], full["download_bytes"] - held)
        row = next(f for f in resumed["required_files"] if f["name"] == gguf)
        self.assertEqual(row["remaining_bytes"], 2_000_000, "the card shows what is left of the file")
        self.assertEqual(row["expected_size"], gguf_size, "and still knows its whole size")

        class Started(Exception):
            pass
        self.scope["download_manager"].new_or_active.side_effect = Started
        free = resumed["download_bytes"] + 1_000_000  # room for the rest, not for the whole download again
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=free)):
            with self.assertRaises(Started, msg="a resume that fits is not refused for lack of space"):
                self.scope["_start_prefetch_pipeline"]("video_fast")
        self.assertOffline()


class JobScope(OfflineScope):
    """The production job, manager and worker, the worker on this thread, with the transfer stubbed."""

    def setUp(self):
        super().setUp()
        from dataclasses import dataclass, field
        classes = [n for n in TREE.body if isinstance(n, ast.ClassDef) and n.name in ("DownloadTask", "PipelineDownload", "DownloadManager")]
        scope = self.scope
        scope.update(dataclass=dataclass, field=field, socketio=mock.Mock(), hashlib=hashlib)
        exec(compile(ast.Module(body=classes, type_ignores=[]), "diffuser", "exec"), scope)
        scope["download_manager"] = scope["DownloadManager"]()

        class Inline:
            """The worker runs when it is started, on this thread."""
            def __init__(self, target, daemon=None):
                self.target = target

            def start(self):
                self.target()
        scope["threading"] = mock.Mock(Thread=Inline, Lock=threading.Lock)
        self.fetched = []
        scope["_download_single_file"] = lambda _pl, _tid, name, _url, **_: self.fetched.append(name)


class UpdateJoinTest(JobScope):
    """An update asked while a plain download of the same pipeline runs: the job takes it, or says to wait.

    Before, the request was answered "already in progress" and dropped: the screen then said "Downloaded and verified"
    while the owner's copy from another revision stayed. This runs the production job, manager and worker, the worker
    on this thread, with the transfer stubbed: nothing is downloaded."""

    def setUp(self):
        super().setUp()
        scope = self.scope
        self.names = scope["VISION_GGUF_NAME"], scope["VISION_MMPROJ_NAME"]
        for name, extra in zip(self.names, (0, 4096)):
            path = self.models / name
            with open(path, "wb") as stream:
                stream.write(b"GGUF")
                stream.truncate(scope["EXPECTED_SIZES"][name] + extra)

    def test_an_update_that_joins_a_plain_download_replaces_what_it_kept(self):
        scope, status = self.scope, self.scope["_single_file_status"]
        joined = []

        def watched(entry):
            seen = status(entry)
            # The plain download has just found the owner's copy from another revision, and keeps it: now the
            # owner asks for the update.
            running = any(job.status == "downloading" for job in scope["download_manager"].pipelines.values())
            if entry.get("name") == self.names[1] and running and not joined:
                joined.append(None)
                joined[0] = scope["_start_prefetch_pipeline"]("vision", update=True)
            return seen
        scope["_single_file_status"] = watched
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10**12)):
            started = scope["_start_prefetch_pipeline"]("vision")
        self.assertEqual(started["http_status"], 202)
        self.assertEqual(joined[0]["http_status"], 202, "the update joined the running download")
        self.assertEqual(joined[0]["json"]["pipeline_id"], started["json"]["pipeline_id"])
        self.assertEqual(self.fetched, [self.names[1]], "the copy it kept was fetched again, replaced")
        job = scope["download_manager"].pipelines[started["json"]["pipeline_id"]]
        self.assertEqual(job.status, "completed")
        self.assertOffline()

    def test_a_plain_download_alone_keeps_the_owners_copy(self):
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10**12)):
            started = self.scope["_start_prefetch_pipeline"]("vision")
        self.assertEqual(started["http_status"], 202)
        self.assertEqual(self.fetched, [], "an update is never made unasked")

    def test_an_update_after_the_job_has_fetched_all_it_will_is_told_to_wait(self):
        manager = self.scope["download_manager"]
        job, created = manager.new_or_active("vision")
        self.assertTrue(created)
        manager.set_status(job, "downloading")
        self.assertEqual(manager.take_kept(job, []), [], "nothing kept: the job ends its updates")
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10**12)):
            answer = self.scope["_start_prefetch_pipeline"]("vision", update=True)
        self.assertEqual(answer["http_status"], 409)
        self.assertEqual(answer["json"]["error"], "download_running")
        self.assertEqual(answer["json"]["message"], "A download is running; update after it finishes.")
        self.assertFalse(job.update, "the running job was not changed")

    def test_an_update_that_does_not_fit_beside_the_owners_copy_is_refused(self):
        manager = self.scope["download_manager"]
        job, _ = manager.new_or_active("vision")
        manager.set_status(job, "downloading")
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=1)):
            answer = self.scope["_start_prefetch_pipeline"]("vision", update=True)
        self.assertEqual(answer["http_status"], 507)
        self.assertFalse(job.update)


class ListedScope(JobScope):
    """A repository known by its listing, for the production readiness, Verify and worker, the transfer stubbed."""

    REPO = "test/listed"

    def setUp(self):
        super().setUp()
        # A repository's task names its download: the manager's helpers that name tasks.
        named = [n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name.startswith("_tid_")]
        exec(compile(ast.Module(body=named, type_ignores=[]), "diffuser", "exec"), self.scope)

    def listed(self, held: Dict[str, bytes]) -> Path:
        """A repository known by its listing, a tokenizer pinned in it with a digest, its weights listed without one."""
        self.data = b"y" * 64
        digest = hashlib.sha256(self.data).hexdigest()
        listing = {"model.bin": (10, None), "tok/tokenizer.json": (64, digest)}
        for patcher in (mock.patch.dict(self.scope["REPO_SPECS"], {self.REPO: {"must_files": ["model.bin"]}}),
                        mock.patch.dict(self.scope["LISTED_REPO_FILES"], {self.REPO: listing}),
                        mock.patch.dict(self.scope["PINNED_REPO_FILES"], {self.REPO: {"tok/tokenizer.json": (64, digest)}}),
                        mock.patch.dict(self.scope["HUB_REVISIONS"], {self.REPO: "1" * 40}),
                        mock.patch.dict(self.scope, {"_cached_plan_for": lambda name: {"repos_to_fetch": [self.REPO], "single_files": []},
                                                     "allow_patterns_for_repo": lambda repo: None,
                                                     "_list_required_remote_files": lambda repo, allow_patterns=None:
                                                         [{"path": name, "size": size} for name, (size, _sha) in listing.items()]})):
            patcher.start()
            self.addCleanup(patcher.stop)
        root = self.scope["repo_local_dir"](self.REPO)
        for name, data in held.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_bytes(data)
        return root

    def judged(self):
        report = self.scope["_repo_completeness"](self.REPO)
        verify = [(item["name"], item.get("status")) for item in self.scope["_verify_items"]({"repos_to_fetch": [self.REPO], "single_files": []})]
        return report, verify


class OneListTest(ListedScope):
    """Readiness, Verify and a download judge the same files of a repository: those its spec pins at a size, and those
    its listing pins with a digest (_repo_pinned_files). Before, readiness read the spec's sizes only, so a tokenizer
    cut short in a repository known by its listing was ready for readiness and damaged for Verify, and an update that
    joined a running download never fetched it again. These run the production readiness, Verify and worker with the
    transfer stubbed: nothing is downloaded."""

    def test_a_listed_file_cut_short_is_missing_for_readiness_as_it_is_damaged_for_verify(self):
        self.listed({"model.bin": b"w" * 10, "tok/tokenizer.json": b"y" * 40})
        report, verify = self.judged()
        self.assertFalse(report["ok"], "a tokenizer cut short is not ready")
        self.assertEqual(report["missing"], ["tok/tokenizer.json (incomplete)"])
        self.assertEqual(report["bytes"], 64, "the whole file is downloaded again, and only it")
        self.assertEqual(verify, [(f"{self.REPO}/tok/tokenizer.json", "damaged")])
        self.assertOffline()

    def test_a_listed_file_missing_is_counted_once_by_the_listing(self):
        self.listed({"model.bin": b"w" * 10})
        report, verify = self.judged()
        self.assertEqual(report["missing"], ["tok/tokenizer.json"])
        self.assertEqual(report["bytes"], 64)
        self.assertEqual(verify, [], "a missing file is left to Download Required")

    def test_a_listed_file_from_another_revision_is_an_update_a_joined_download_fetches(self):
        root = self.listed({"model.bin": b"w" * 10, "tok/tokenizer.json": b"y" * 64 + b"more"})
        report, verify = self.judged()
        self.assertTrue(report["ok"], "the owner's copy is usable as it is")
        self.assertEqual(report["updates"], [{"name": "tok/tokenizer.json", "bytes": 64, "reason": "other_revision"}])
        self.assertEqual(verify, [(f"{self.REPO}/tok/tokenizer.json", "other_revision")])
        # A plain download keeps the owner's copy; an update that joins it while it runs fetches that copy again.
        calls, joined = [], []

        def transfer(_pl, _tid, _repo, _manifest, update=False):
            calls.append(update)
            if not update and not joined:
                joined.append(self.scope["_start_prefetch_pipeline"]("p", update=True))
            elif update:
                (root / "tok/tokenizer.json").write_bytes(self.data)
        self.scope["_download_repo_files"] = transfer
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10**12)):
            started = self.scope["_start_prefetch_pipeline"]("p")
        self.assertEqual(started["http_status"], 202)
        self.assertEqual(joined[0]["http_status"], 202, "the update joined the running download")
        self.assertEqual(calls, [False, True], "what the plain download kept was fetched again by the update")
        self.assertEqual(self.scope["download_manager"].pipelines[started["json"]["pipeline_id"]].status, "completed")
        self.assertEqual(self.judged()[0]["updates"], [], "the pinned upload replaced it")
        self.assertOffline()

    def test_a_spec_pinned_file_of_another_revision_still_joins(self):
        # The case that already worked, kept working: a size the spec pins, without a listing.
        data = b"x" * 64
        for patcher in (mock.patch.dict(self.scope["REPO_SPECS"], {self.REPO: {"file_sizes": {"a.bin": 64}}}),
                        mock.patch.dict(self.scope["PINNED_REPO_FILES"], {self.REPO: {"a.bin": (64, hashlib.sha256(data).hexdigest())}})):
            patcher.start()
            self.addCleanup(patcher.stop)
        root = self.scope["repo_local_dir"](self.REPO)
        root.mkdir(parents=True)
        (root / "a.bin").write_bytes(data + b"extra")
        report, verify = self.judged()
        self.assertEqual(report["updates"], [{"name": "a.bin", "bytes": 64, "reason": "other_revision"}])
        self.assertEqual(verify, [(f"{self.REPO}/a.bin", "other_revision")])

    def test_every_size_a_spec_pins_is_pinned_with_its_digest(self):
        # A download checks PINNED_REPO_FILES; readiness and Verify read those and the sizes a spec pins. The same
        # files, at the same sizes, so a download never keeps a file readiness counts missing, or the reverse.
        for repo, spec in self.scope["REPO_SPECS"].items():
            for name, size in spec.get("file_sizes", {}).items():
                with self.subTest(repo=repo, name=name):
                    self.assertEqual(self.scope["PINNED_REPO_FILES"].get(repo, {}).get(name, (None,))[0], size)

    def test_kokoro_judges_the_pinned_files_it_holds_as_verify_does(self):
        repo = self.scope["KOKORO_REPO"]
        root = self.scope["repo_local_dir"](repo)
        pins = self.scope["PINNED_REPO_FILES"][repo]
        for name in self.scope["kokoro_repo_files"](self.scope["KOKORO_VOICES"]):
            size = self.scope["LISTED_REPO_FILES"][repo][name][0]
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            with open(root / name, "wb") as stream:
                stream.truncate(size)
        self.assertTrue(self.scope["_repo_completeness"](repo)["ok"])
        voice = next(name for name in pins if name.startswith("voices/") and (root / name).is_file())
        with open(root / voice, "r+b") as stream:
            stream.truncate(pins[voice][0] - 100)
        report = self.scope["_repo_completeness"](repo)
        verify = [(item["name"], item.get("status")) for item in self.scope["_verify_items"]({"repos_to_fetch": [repo], "single_files": []})]
        self.assertFalse(report["ok"])
        self.assertEqual(report["missing"], [f"{voice} (incomplete)"])
        self.assertIn((f"{repo}/{voice}", "damaged"), verify)
        with open(root / voice, "r+b") as stream:
            stream.truncate(pins[voice][0] + 100)
        report = self.scope["_repo_completeness"](repo)
        self.assertTrue(report["ok"])
        self.assertEqual(report["updates"], [{"name": voice, "bytes": pins[voice][0], "reason": "other_revision"}])
        self.assertOffline()


    def test_kokoro_reads_a_voice_verify_found_other_bytes_in_as_damaged(self):
        # Verify found other bytes than the pin's in a voice at its pinned size, and kept that beside it: readiness
        # reads it as the other repositories do, damaged and downloaded again. Before, Kokoro's branch never read the
        # marker, so the voice stayed ready and the download was never offered.
        repo = self.scope["KOKORO_REPO"]
        root = self.scope["repo_local_dir"](repo)
        pins = self.scope["PINNED_REPO_FILES"][repo]
        for name in self.scope["kokoro_repo_files"](self.scope["KOKORO_VOICES"]):
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            with open(root / name, "wb") as stream:
                stream.truncate(self.scope["LISTED_REPO_FILES"][repo][name][0])
        held = [name for name in pins if (root / name).is_file()]
        voice = next(name for name in held if name.startswith("voices/"))
        for name in held:
            self.scope["_write_verified_marker"](root / name, root, "0" * 64 if name == voice else pins[name][1])
        report = self.scope["_repo_completeness"](repo)
        self.assertFalse(report["ok"])
        self.assertEqual(report["missing"], [f"{voice} (damaged)"])
        self.assertEqual(report["bytes"], pins[voice][0], "the voice is downloaded again, and only it")
        self.assertTrue(report["damaged"], "the card says it is damaged")
        # Once its bytes are the pin's again, it is ready.
        self.scope["_write_verified_marker"](root / voice, root, pins[voice][1])
        self.assertTrue(self.scope["_repo_completeness"](repo)["ok"])
        self.assertOffline()

class VideoAdapterTest(OfflineScope):
    """Image-to-video applies an adapter that text-to-video never reads: only image-to-video needs it."""

    def files(self, plan):
        return [entry["name"] for entry in self.scope["_cached_plan_for"](plan)["single_files"]]

    def test_only_image_to_video_lists_the_adapter(self):
        adapter, gguf = self.scope["LTX2_I2V_LORA_NAME"], self.scope["LTX2_GGUF_NAME"]
        self.assertEqual(self.files("video_fast_t2v"), [gguf])
        for plan in ("video_fast", "ltx2_video_gguf"):
            self.assertEqual(self.files(plan), [gguf, adapter], plan)
        t2v = self.client.post("/pipelines/plan", json={"pipeline": "video_fast_t2v"}).json
        i2v = self.client.post("/pipelines/plan", json={"pipeline": "video_fast"}).json
        self.assertEqual(i2v["download_bytes"] - t2v["download_bytes"], self.scope["LTX2_I2V_LORA_SIZE"])
        self.assertOffline()

    def test_the_video_route_checks_the_plan_of_its_mode(self):
        picks = [call.args[0] for call in ast.walk(TREE) if isinstance(call, ast.Call) and isinstance(call.func, ast.Name)
                 and call.func.id == "_ensure_files_present_or_start" and call.args and isinstance(call.args[0], ast.IfExp)
                 and ast.unparse(call.args[0].test) == "mode == 't2v'"]
        self.assertEqual([(pick.body.value, pick.orelse.value) for pick in picks], [("video_fast_t2v", "ltx2_video_gguf")])

    def test_image_to_video_refuses_without_the_adapter_and_text_to_video_does_not_need_it(self):
        name = self.scope["LTX2_GGUF_NAME"]
        with open(self.models / name, "wb") as handle:
            handle.write(b"GGUF")
            handle.truncate(self.scope["EXPECTED_SIZES"][name])
        ready = lambda rid: {"repo": rid, "ok": True, "missing": []}
        with mock.patch.dict(sys.modules, {"video_enhance": mock.Mock(verify_asset=lambda *_: None)}), \
                mock.patch.dict(self.scope, {"_cached_repo_readiness": ready}), self.app.app_context():
            self.assertIsNone(self.scope["_ensure_files_present_or_start"]("video_fast_t2v"))
            response, status = self.scope["_ensure_files_present_or_start"]("ltx2_video_gguf")
            refusal = response.get_json()
        self.assertEqual(status, 412)
        self.assertEqual([entry["name"] for entry in refusal["missing_files"]], [self.scope["LTX2_I2V_LORA_NAME"]],
                         "listed under Download Required, not skipped")
        self.assertOffline()

    def cache_copy(self, data):
        """The adapter where an earlier install's hf_hub_download left it."""
        folder = Path(os.environ["HF_HUB_CACHE"]) / ("models--" + self.scope["LTX2_I2V_LORA_REPO"].replace("/", "--"))
        revision = "a" * 40
        (folder / "refs").mkdir(parents=True)
        (folder / "refs" / "main").write_text(revision)
        path = folder / "snapshots" / revision / self.scope["LTX2_I2V_LORA_FILENAME"]
        path.parent.mkdir(parents=True)
        path.write_bytes(data)
        return path

    def test_a_copy_in_the_hub_cache_is_the_owners_and_read_in_place(self):
        # The copy load_lora_weights left in the Hugging Face cache is the owner's, like one in the model directory:
        # readiness never hashes it, and Verify's result is kept in the model directory, the cache being the Hub's.
        data = b"\x01" * 4096
        path = self.cache_copy(data)
        digest = hashlib.sha256(data).hexdigest()
        # A pinned digest it does not have: readiness cannot tell without hashing, and does not hash.
        pin = {"LTX2_I2V_LORA_SIZE": len(data), "LTX2_I2V_LORA_SHA256": "f" * 64,
               "_is_valid_safetensors": lambda _path: True}
        status = lambda: self.scope["_single_file_status"](self.scope["_ltx2_i2v_lora_entry"]())
        with mock.patch.dict(self.scope, pin):
            found = status()
            self.assertEqual((found["ok"], found["verified"], found["other_revision"]), (True, False, False))
            self.assertEqual(Path(found["path"]).resolve(), path.resolve())
            self.assertEqual(self.scope["_ltx2_i2v_lora_path"]().resolve(), path.resolve(), "the loader reads that copy")
            self.assertEqual(found["remaining_bytes"], 0, "nothing left to download")
            # Verify found other bytes at its pinned size: damaged, downloaded again into the model directory.
            self.scope["_write_verified_marker"](path, self.models, digest, None, Path(found["marker"]))
            found = status()
            self.assertEqual((found["ok"], found["other_revision"], found["damaged"], found["reason"]), (False, False, True, "digest_mismatch"))
            self.assertTrue(Path(found["marker"]).is_relative_to(self.models), "kept in the model directory")
        with mock.patch.dict(self.scope, {**pin, "LTX2_I2V_LORA_SHA256": digest}):
            found = status()
            self.assertEqual((found["ok"], found["verified"], found["other_revision"]), (True, True, False))
        # At another size: another revision of the adapter, still the owner's and read in place.
        with mock.patch.dict(self.scope, {**pin, "LTX2_I2V_LORA_SIZE": len(data) + 1}):
            found = status()
            self.assertEqual((found["ok"], found["other_revision"]), (True, True))
        self.assertFalse((self.models / self.scope["LTX2_I2V_LORA_NAME"]).exists(), "nothing is copied or fetched")
        self.assertOffline()

class VerifyTest(OfflineScope):
    """Gigabytes are hashed when a download completes, and when the owner asks to verify: never by readiness."""

    def setUp(self):
        super().setUp()
        self.single = b"pinned single file"
        self.repo_file = b"another upload of the same size!"
        self.entry = {"name": "model.gguf", "url": "https://example.test/model.gguf", "size": len(self.single),
                      "sha256": hashlib.sha256(self.single).hexdigest()}
        plan = {"repos_to_fetch": ["test/verify"], "single_files": [self.entry]}
        self.hashed = []
        digest = hashlib.file_digest

        def counted(stream, name):
            self.hashed.append(Path(stream.name).name)
            return digest(stream, name)
        for patcher in (
                mock.patch.dict(self.scope, {"_cached_plan_for": lambda name: plan if name == "p" else (_ for _ in ()).throw(ValueError(name)),
                                             "PINNED_REPO_FILES": {"test/verify": {"a.bin": (len(self.repo_file), "0" * 64)}},
                                             "_is_valid_gguf": lambda _path: True,
                                             "hashlib": mock.Mock(file_digest=counted)}),
                mock.patch.dict(self.scope["REPO_SPECS"], {"test/verify": {"file_sizes": {"a.bin": len(self.repo_file)}}}),
                mock.patch.dict(self.scope["HUB_REVISIONS"], {"test/verify": "1" * 40})):
            patcher.start()
            self.addCleanup(patcher.stop)
        (self.models / "model.gguf").write_bytes(self.single)
        self.root = self.scope["repo_local_dir"]("test/verify")
        self.root.mkdir(parents=True)
        (self.root / "a.bin").write_bytes(self.repo_file)

    def verify(self):
        """Starts a check and reads it until it is done, as the screen does."""
        response = self.client.post("/pipelines/verify", json={"pipeline": "p"})
        self.assertEqual(response.status_code, 202)
        started = response.get_json()
        self.assertEqual((started["pipeline"], started["count"]), ("p", 2))
        for _ in range(500):
            job = self.client.get("/pipelines/verify/p").get_json()
            if job["status"] == "done":
                return job
            time.sleep(0.01)
        self.fail("the check did not finish")

    def test_readiness_never_hashes_and_verify_records_what_each_file_holds(self):
        self.assertTrue(self.scope["_single_file_status"](self.entry)["ok"])
        self.assertTrue(self.scope["_repo_completeness"]("test/verify")["ok"])
        self.assertEqual(self.hashed, [], "readiness hashed a file")
        result = self.verify()
        self.assertEqual(result["files"], [{"name": "model.gguf", "status": "verified"},
                                           {"name": "test/verify/a.bin", "status": "damaged"}])
        self.assertFalse(result["ok"])
        self.assertEqual(sorted(self.hashed), ["a.bin", "model.gguf"])
        # Every byte read is counted, for the screen's progress.
        self.assertEqual((result["bytes_done"], result["bytes_total"]), (len(self.single) + len(self.repo_file),) * 2)
        # Kept beside each file: readiness reads it, and a second Verify reads nothing again.
        self.assertTrue(self.scope["_single_file_status"](self.entry)["verified"])
        report = self.scope["_repo_completeness"]("test/verify")
        # Other bytes at the pinned size, from a pinned commit, are damage: missing, and downloaded again whole.
        self.assertFalse(report["ok"])
        self.assertEqual((report["missing"], report["updates"], report["bytes"]), (["a.bin (damaged)"], [], len(self.repo_file)))
        self.assertEqual(self.verify()["files"], result["files"])
        self.assertEqual(len(self.hashed), 2, "a file unchanged since was hashed again")
        # Changed since: read again.
        (self.models / "model.gguf").write_bytes(self.single)
        os.utime(self.models / "model.gguf", ns=(1, 1))
        self.verify()
        self.assertEqual(self.hashed[2:], ["model.gguf"])
        self.assertOffline()

    def test_a_check_already_running_is_answered_instead_of_a_second_one(self):
        started = []
        thread = mock.Mock(side_effect=lambda **kwargs: started.append(kwargs) or mock.Mock())
        with mock.patch.dict(self.scope, {"threading": mock.Mock(Thread=thread)}):
            first = self.client.post("/pipelines/verify", json={"pipeline": "p"}).get_json()
            second = self.client.post("/pipelines/verify", json={"pipeline": "p"}).get_json()
        self.assertEqual(len(started), 1)
        self.assertEqual((first["status"], second["status"]), ("running", "running"))
        self.assertEqual(self.client.get("/pipelines/verify/p").get_json()["bytes_total"], len(self.single) + len(self.repo_file))
        self.assertEqual(self.hashed, [], "nothing is read before the job runs")
        self.assertOffline()

    def test_a_missing_file_is_left_to_download_required(self):
        self.assertEqual(self.client.get("/pipelines/verify/p").status_code, 404, "no check was started")
        (self.models / "model.gguf").unlink()
        response = self.client.post("/pipelines/verify", json={"pipeline": "p"})
        self.assertEqual(response.get_json()["count"], 1)
        for _ in range(500):
            job = self.client.get("/pipelines/verify/p").get_json()
            if job["status"] == "done":
                break
            time.sleep(0.01)
        self.assertEqual([item["name"] for item in job["files"]], ["test/verify/a.bin"])
        self.assertEqual(self.client.post("/pipelines/verify", json={}).status_code, 400)
        self.assertEqual(self.client.post("/pipelines/verify", json={"pipeline": "unknown"}).status_code, 400)
        self.assertOffline()

    def test_a_strict_file_holding_other_bytes_is_missing_and_downloaded_again(self):
        # The upscaler runs its pinned code and weights only: another upload is refused there, so it is no update.
        strict = dict(self.entry, strict=True)
        self.assertTrue(self.scope["_single_file_status"](strict)["ok"], "not hashed in readiness")
        self.scope["_write_verified_marker"](self.models / "model.gguf", self.models, "0" * 64)
        status = self.scope["_single_file_status"](strict)
        self.assertEqual((status["ok"], status["other_revision"], status["reason"]), (False, False, "digest_mismatch"))
        self.assertEqual(status["remaining_bytes"], len(self.single))
        # A model file at its pinned size with other bytes is damaged too: never another revision.
        status = self.scope["_single_file_status"](self.entry)
        self.assertEqual((status["ok"], status["other_revision"], status["damaged"]), (False, False, True))
        plan = self.scope["_plan_for"]("video_enhance")
        self.assertTrue(plan["single_files"])
        self.assertTrue(all(entry.get("strict") for entry in plan["single_files"]))
        self.assertTrue(self.scope["_spacy_wheel_entry"]()["strict"])
        self.assertOffline()

    def test_a_file_that_changes_while_it_is_read_records_nothing(self):
        # Its digest is of no one state of the file: a marker for it would vouch for bytes nobody read.
        path = self.models / "model.gguf"
        record = self.scope["_record_digest"]
        status = record(path, self.models, self.entry["sha256"], None, None, lambda _count: os.utime(path, ns=(1, 1)))
        self.assertEqual(status, "unreadable")
        self.assertFalse(self.scope["_verified_marker_path"](path, self.models).exists())
        self.assertEqual(record(path, self.models, self.entry["sha256"]), "verified", "unchanged, it is recorded")
        self.assertTrue(self.scope["_single_file_status"](self.entry)["verified"])
        self.assertOffline()

    def test_verify_reads_each_file_as_readiness_does(self):
        # The upscaler and the tagger run their pinned bytes only: readiness counts a strict file at another size as
        # missing, so Verify must say "damaged — download again", never "an update is available".
        strict = dict(self.entry, strict=True)
        plan = {"repos_to_fetch": ["test/verify"], "single_files": [strict]}
        (self.models / "model.gguf").write_bytes(self.single + b"!")
        self.assertFalse(self.scope["_single_file_status"](strict)["ok"], "readiness counts it missing")
        # A non-weights file smaller than its only known size is cut short: missing, never another revision.
        (self.root / "a.bin").write_bytes(self.repo_file[:-4])
        self.assertEqual(self.scope["_repo_completeness"]("test/verify")["missing"], ["a.bin (incomplete)"])
        items = self.scope["_verify_items"](plan)
        self.assertEqual([(item["name"], item.get("status")) for item in items],
                         [("model.gguf", "damaged"), ("test/verify/a.bin", "damaged")])
        # The same files at another size the owner may keep: another revision on both sides.
        (self.models / "model.gguf").write_bytes(self.single + b"!")
        (self.root / "a.bin").write_bytes(self.repo_file + b"!")
        plan["single_files"] = [self.entry]
        self.assertTrue(self.scope["_single_file_status"](self.entry)["other_revision"])
        self.assertEqual(self.scope["_repo_completeness"]("test/verify")["updates"][0]["name"], "a.bin")
        self.assertEqual([item.get("status") for item in self.scope["_verify_items"](plan)], ["other_revision"] * 2)
        self.assertEqual(self.hashed, [], "none of these is read")
        self.assertOffline()

    def test_the_gguf_digests_are_pinned_for_the_video_and_image_models(self):
        commit = "0" * 40
        for name in (self.scope["Z_GGUF_NAME"], self.scope["LTX2_GGUF_NAME"], self.scope["MINIMAX_H3_TRANSFORMER_NAME"],
                     self.scope["MINIMAX_H3_TEXT_ENCODER_NAME"]):
            with self.subTest(name=name):
                self.assertRegex(self.scope["EXPECTED_SHA256"].get(name, ""), r"^[0-9a-f]{64}$")
                self.assertEqual(self.scope["_sf"](name, f"https://huggingface.co/x/y/resolve/{commit}/f.gguf")["sha256"],
                                 self.scope["EXPECTED_SHA256"][name])


class FailedJobTest(ListedScope):
    """A job that fails outside its downloads fails, with why. Before, a listing that raised before the repository had
    a task left the job with no task to say so, and finalize_if_done called a job with no tasks "completed": the screen
    said "Downloaded and verified" over nothing fetched."""

    def start(self):
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10**12)):
            started = self.scope["_start_prefetch_pipeline"]("p")
        self.assertEqual(started["http_status"], 202)
        return self.scope["download_manager"].pipelines[started["json"]["pipeline_id"]]

    def test_a_listing_that_fails_before_any_task_fails_the_job_with_its_message(self):
        self.listed({})
        fetched = []
        self.scope["_download_repo_files"] = lambda *args, **kwargs: fetched.append(args)

        def unreachable(repo, allow_patterns=None):
            raise OSError("Hugging Face could not be reached")
        self.scope["_list_required_remote_files"] = unreachable
        job = self.start()
        self.assertEqual(job.status, "failed", "never completed with nothing fetched")
        [task] = job.to_dict()["tasks"].values()
        self.assertEqual((task["status"], task["error_message"]), ("failed", "Hugging Face could not be reached"))
        self.assertEqual(fetched, [], "nothing was downloaded")
        self.assertOffline()

    def test_a_worker_that_fails_outside_every_task_fails_the_job_with_why(self):
        self.listed({})
        self.scope["_cached_plan_for"] = lambda name: {"repos_to_fetch": [], "single_files": [{"name": "x.gguf"}]}

        def broken(*_args, **_kwargs):
            raise RuntimeError("the task list could not be written")
        self.scope["download_manager"].add_file_task = broken
        job = self.start()
        self.assertEqual(job.status, "failed")
        self.assertEqual(job.to_dict()["error_message"], "the task list could not be written")
        self.assertEqual(job.tasks, {})

    def test_a_cancelled_job_stays_cancelled_when_its_listing_fails(self):
        self.listed({})

        def cancelled_then_unreachable(repo, allow_patterns=None):
            for job in self.scope["download_manager"].pipelines.values():
                self.scope["download_manager"].cancel_pipeline(job.pipeline_id)
            raise OSError("Hugging Face could not be reached")
        self.scope["_list_required_remote_files"] = cancelled_then_unreachable
        self.assertEqual(self.start().status, "cancelled")



class CancelledJobTest(FailedJobTest):
    """A cancelled job ends cancelled, whatever it was doing, and never stands in the way of the next download. Before,
    a cancel during a repository's listing or transfer left the single files after it with tasks made after the
    cancel, the first marked cancelled and the rest pending: finalize_if_done called the job "downloading", and every
    later request was answered "Prefetch already in progress" by a job that would never run again. These run the
    production job, manager and worker, the worker on this thread, with the transfer stubbed: nothing is downloaded."""

    def files(self, count):
        self.listed({})
        self.scope["_cached_plan_for"] = lambda name: {"repos_to_fetch": [self.REPO], "single_files": [{"name": f"f{i}.gguf", "size": 10} for i in range(count)]}
        self.scope["_single_file_status"] = lambda f: {"exists": False, "ok": False, "other_revision": False, "name": f["name"], "url": "https://x.test/" + f["name"], "size_on_disk": 0}
        self.scope["_download_need"] = lambda a, b: {"download_bytes": 0, "free_bytes": None}

    def cancel_all(self):
        manager = self.scope["download_manager"]
        for job in list(manager.pipelines.values()):
            manager.cancel_pipeline(job.pipeline_id)

    def assertEnded(self, job):
        self.assertEqual(job.status, "cancelled")
        self.assertEqual({task.status for task in job.tasks.values()} - {"cancelled", "completed"}, set(), "no task is left to run")
        self.assertEqual(self.fetched, [], "nothing was fetched after the cancel")

    def test_a_cancel_during_the_transfer_ends_the_job_and_the_next_request_starts_another(self):
        self.files(2)

        def cancelled(pl, tid, *args, **kwargs):
            self.cancel_all()  # the owner cancels while the repository downloads
        self.scope["_download_repo_files"] = cancelled
        job = self.start()
        self.assertEnded(job)
        with mock.patch.object(shutil, "disk_usage", return_value=mock.Mock(free=10**12)):
            again = self.scope["_start_prefetch_pipeline"]("p")
        self.assertEqual((again["http_status"], again["json"]["message"]), (202, "Prefetch started"))
        self.assertNotEqual(again["json"]["pipeline_id"], job.pipeline_id, "a new job, not the cancelled one")
        self.assertOffline()

    def test_a_cancel_during_the_listing_ends_the_job_however_many_files_follow(self):
        for count in (0, 1, 2, 3):
            for fails in (True, False):
                with self.subTest(files=count, listing_fails=fails):
                    self.fetched.clear()
                    self.files(count)

                    def listing(repo, allow_patterns=None):
                        self.cancel_all()
                        if fails:
                            raise OSError("Hugging Face could not be reached")
                        return [{"path": "model.bin", "size": 10}]
                    self.scope["_list_required_remote_files"] = listing
                    transfers = []
                    self.scope["_download_repo_files"] = lambda *args, **kwargs: transfers.append(args)
                    self.assertEnded(self.start())
                    self.assertEqual(transfers, [], "no transfer starts after the cancel")

    def test_a_cancelled_or_failed_job_never_blocks_a_new_one(self):
        manager = self.scope["download_manager"]
        for ended in ("cancelled", "failed"):
            with self.subTest(ended=ended):
                job, created = manager.new_or_active("p")
                self.assertTrue(created)
                # As a worker still unwinding may leave it: cancelled, its status not yet caught up.
                manager.set_status(job, "downloading")
                if ended == "cancelled":
                    job.cancelled = True
                else:
                    job.error_message = "the worker stopped"
                    manager.finalize_if_done(job)
                again, created = manager.new_or_active("p")
                self.assertTrue(created, f"a {ended} job does not answer for a new download")
                self.assertNotEqual(again.pipeline_id, job.pipeline_id)
                manager.cancel_pipeline(again.pipeline_id)
                manager.finalize_if_done(again)

    def test_a_task_made_after_the_cancel_starts_cancelled(self):
        manager = self.scope["download_manager"]
        job, _ = manager.new_or_active("p")
        manager.cancel_pipeline(job.pipeline_id)
        tasks = [manager.add_repo_task(job, self.REPO, 10), manager.add_file_task(job, "f0.gguf", 10)]
        self.assertEqual([job.tasks[tid].status for tid in tasks], ["cancelled", "cancelled"])
        manager.finalize_if_done(job)
        self.assertEqual(job.status, "cancelled")

    def test_a_failure_with_no_words_says_so_by_code_for_the_app_to_word(self):
        # The server writes no English for the app to show: a failure without words carries the code "no_reason",
        # which the app reads as its own sentence in the person's language. A failure with words carries them, no code.
        self.files(1)

        def silent(repo, allow_patterns=None):
            raise OSError("")
        self.scope["_list_required_remote_files"] = silent
        job = self.start()
        self.assertEqual(job.status, "failed")
        failed = [task.to_dict() for task in job.tasks.values() if task.status == "failed"]
        self.assertTrue(failed, "a task failed")
        for task in failed:
            self.assertEqual(task["error_message"], "", f"no server words: {task}")
            self.assertEqual(task["error_code"], "no_reason", f"the code says why: {task}")

        def worded(repo, allow_patterns=None):
            raise OSError("The repository answered 403")
        self.scope["_list_required_remote_files"] = worded
        job = self.start()
        failed = [task.to_dict() for task in job.tasks.values() if task.status == "failed"]
        self.assertTrue(failed and all(task["error_message"] == "The repository answered 403" and task["error_code"] is None for task in failed), failed)

if __name__ == "__main__":
    unittest.main()
