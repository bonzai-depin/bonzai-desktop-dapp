"""LTX-2 and Wan 2.2 read only what is on this device.

A generation whose files are missing is refused and lists them, so the screen can show them under
Download Required: it never fetches them, never asks the network for their size, and writes nothing.
The models are read from the folders the downloader fills, never through a repository id, which
would read the Hugging Face cache instead, or download into it.
"""
import ast
import re
import math
import secrets
import socket
import sys
import tempfile
import time
import unittest
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
DIFFUSER = (ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8")
TREE = ast.parse(DIFFUSER)
GUARD = ("_auto_download", "_ensure_files_present_or_start", "_cached_plan_for", "_plan_for", "_sf", "_pinned_hub_url", "_hub_revision", "_ltx2_i2v_lora_entry", "_expected_size", "_single_file_status",
         "_cached_repo_readiness", "_repo_readiness", "_repo_completeness", "repo_local_dir", "normalize_model_filename",
         "_json_sanitize", "_nonzero", "_listed_bytes")
# Text-to-video reads no image, so it starts the plan without the image adapter.
ROUTES = {"/video": ("ltx2_gguf_video", "video_fast_t2v", {"prompt": "A harbour at dawn", "mode": "t2v"}),
          "/video/quality": ("wan_i2v_video", "video_quality", {"prompt": "A harbour at dawn", "image_base64": "aGk="})}
LOADERS = {"from_pretrained", "from_single_file", "load_config"}


def functions(tree, *names):
    found = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names}
    assert sorted(found) == sorted(names), sorted(set(names) - set(found))
    return [found[name] for name in names]


class VideoRefusalTest(unittest.TestCase):
    def setUp(self):
        from flask import Flask, jsonify, request
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        constants = [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                     and isinstance(node.targets[0], ast.Name)
                     and node.targets[0].id.startswith(("LTX2_", "WAN_", "EXPECTED_SIZES", "EXPECTED_SHA256", "HUB_REVISIONS", "PREVIOUS_SIZES", "LISTED_REPO_FILES"))]
        self.app = Flask(__name__)
        self.prefetch = mock.Mock(return_value={"json": {"status": "downloading"}, "http_status": 202})
        # Recorded, not raised: the size lookup swallows exceptions, so a raise would pass unseen.
        self.lookups = mock.Mock(side_effect=OSError("no network in this test"))
        self.connections = []
        scope = dict(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.root, Path=Path, math=math, secrets=secrets, re=re,
            time=time, datetime=datetime, date=date, Decimal=Decimal, Any=Any, Dict=Dict, List=List, Optional=Optional,
            Tuple=Tuple, _plan_cache={}, _readiness_cache={}, _READINESS_TTL=30, REPO_SPECS={},
            DEFAULT_SPEC={"must_files": ["model_index.json"]}, KOKORO_REPO="hexgrad/Kokoro-82M", _hf_token=lambda: None,
            _start_prefetch_pipeline=self.prefetch, requests=mock.Mock(head=self.lookups), _mps_clear_memory=lambda: None,
            genbus=mock.Mock(**{"new.side_effect": AssertionError("a refused request started a generation")}),
            DeviceManager=mock.Mock(**{"get_device.side_effect": AssertionError("a refused request reached the device")}),
        )
        names = [name for name, _, _ in ROUTES.values()]
        exec(compile(ast.Module(body=constants + functions(TREE, *GUARD, *names), type_ignores=[]), "diffuser", "exec"), scope)

        def connect(_socket, address):
            self.connections.append(address)
            raise OSError("no network in this test")
        patcher = mock.patch.object(socket.socket, "connect", connect)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def assertNothingFetched(self):
        self.prefetch.assert_not_called()
        self.lookups.assert_not_called()
        self.assertEqual(self.connections, [], "a refused request opened a connection")
        self.assertEqual(list(self.root.rglob("*")), [], "a refused request wrote to the model directory")

    def test_a_generation_without_its_files_refuses_and_lists_them(self):
        for path, (_, _, body) in ROUTES.items():
            for flag in ({}, {"auto_download": False}, {"auto_download": "true"}, {"auto_download": 1}):
                with self.subTest(path=path, flag=flag):
                    response = self.client.post(path, json={**body, **flag})
                    self.assertEqual(response.status_code, 412, response.json)
                    self.assertEqual(response.json["error"], "assets_missing")
                    self.assertTrue(response.json["missing_files"] or response.json["missing_repos"])
        self.assertNothingFetched()

    def test_only_a_json_true_starts_the_download(self):
        for path, (_, pipeline, body) in ROUTES.items():
            with self.subTest(path=path):
                self.prefetch.reset_mock()
                self.assertEqual(self.client.post(path, json={**body, "auto_download": True}).status_code, 202)
                self.prefetch.assert_called_once_with(pipeline)


class LocalFoldersTest(unittest.TestCase):
    def loads(self, tree, *names):
        for node in functions(tree, *names):
            for call in ast.walk(node):
                if isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute) and call.func.attr in LOADERS:
                    yield node.name, call

    def test_every_load_reads_the_downloaded_folder_only(self):
        server = ast.parse((ROOT / "src" / "server" / "wan_residency.py").read_text(encoding="utf-8"))
        wan_class = [node for node in server.body if isinstance(node, ast.ClassDef) and node.name == "WanResidency"]
        loads = [*self.loads(TREE, "ltx2_gguf_video", "wan_i2v_video", "_encode_audio_to_latents",
                             "image_standard_sdxl", "z_image_quality"),
                 *self.loads(ast.Module(body=wan_class[0].body, type_ignores=[]), "activate")]
        self.assertGreaterEqual(len(loads), 12)
        for name, call in loads:
            with self.subTest(function=name, line=call.lineno):
                local = [k for k in call.keywords if k.arg == "local_files_only"]
                self.assertTrue(local and isinstance(local[0].value, ast.Constant) and local[0].value.value is True,
                                f"{name}:{call.lineno} may reach the Hub")
                first = call.args[0] if call.args else None
                self.assertFalse(isinstance(first, ast.Name) and first.id.endswith("_REPO"),
                                 f"{name}:{call.lineno} loads by repository id")

    def test_no_route_switches_the_hub_offline_at_run_time(self):
        # Flipping a process-wide variable while other requests run lets one route's download slip into another's.
        self.assertNotIn("HF_HUB_OFFLINE", DIFFUSER)
        self.assertNotIn("offline_mode_if_complete", DIFFUSER)


def closure(*roots, stop=()):
    """Every function and class of the service that `roots` reach by name, so a harness runs the real checks. Names in
    `stop` are the harness's own and are not followed."""
    defined = {node.name: node for node in TREE.body if isinstance(node, (ast.FunctionDef, ast.ClassDef))}
    seen, queue = {}, list(roots)
    while queue:
        name = queue.pop()
        if name in seen or name not in defined or name in stop:
            continue
        seen[name] = defined[name]
        queue.extend(node.id for node in ast.walk(defined[name]) if isinstance(node, ast.Name))
    return [node for node in TREE.body if node in seen.values()]


class ImageToVideoAdapterTest(unittest.TestCase):
    """Image-to-video applies a checked adapter. One the pipeline cannot load stops the run: going on without it would
    make a clip that ignores the owner's image."""

    def setUp(self):
        import base64
        import hashlib
        import io
        import struct
        from flask import Flask, jsonify, request
        from PIL import Image
        from safetensors import safe_open
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        # Pinned, and readable as safetensors, but not an adapter: it passes every check made before it is read.
        header = b'{"not_an_adapter":{"dtype":"F32","shape":[2],"data_offsets":[0,8]}}'
        stub = struct.pack("<Q", len(header)) + header + bytes(8)
        def literal(node):
            try:
                ast.literal_eval(node)
                return True
            except ValueError:
                return False
        # Every plain constant of the service, as the checks read them.
        constants = [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                     and isinstance(node.targets[0], ast.Name) and literal(node.value)]
        self.app = Flask(__name__)
        self.genbus = mock.Mock(**{"new.return_value": "generation"})
        self.loaded = []
        self.pipe = mock.MagicMock()
        self.pipe.load_lora_weights.side_effect = self.load_adapter
        self.pipelines = {name: mock.Mock(**{"from_pretrained.return_value": self.pipe}) for name in ("LTX2Pipeline", "LTX2ImageToVideoPipeline")}
        scope = dict(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.root, Path=Path, math=math, re=re, time=time,
            hashlib=hashlib, io=io, Image=Image, os=__import__("os"), threading=__import__("threading"), json=__import__("json"),
            datetime=datetime, date=date, Decimal=Decimal,
            Any=Any, Dict=Dict, List=List, Optional=Optional, Tuple=Tuple, base64=base64, logger=mock.Mock(),
            _safetensors_open=safe_open, _readiness_cache={}, _READINESS_TTL=30, genbus=self.genbus, gc=mock.Mock(),
            torch=mock.MagicMock(), _mps_clear_memory=lambda: None, load_image=mock.Mock(side_effect=AssertionError("no URL here")),
            DeviceManager=mock.Mock(**{"get_device.return_value": mock.Mock(type="cpu")}),
            GGUFQuantizationConfig=mock.Mock(), LTX2VideoTransformer3DModel=mock.Mock(), **self.pipelines,
        )
        body = constants + closure("ltx2_gguf_video", "_ltx2_i2v_lora_path", "AdapterLoadFailed", "_decode_image_base64",
                                   stop={"_ensure_files_present_or_start", "_mps_clear_memory", "DeviceManager", "_encode_audio_to_latents"})
        exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), scope)
        # The adapter on this device is the stub, pinned at its own size and digest.
        (self.root / scope["LTX2_I2V_LORA_NAME"]).write_bytes(stub)
        scope.update(LTX2_I2V_LORA_SIZE=len(stub), LTX2_I2V_LORA_SHA256=hashlib.sha256(stub).hexdigest(),
                     _ensure_files_present_or_start=lambda *_args, **_kwargs: None, _encode_audio_to_latents=mock.Mock())
        self.scope = scope
        patcher = mock.patch("huggingface_hub.try_to_load_from_cache", return_value=None)
        patcher.start()
        self.addCleanup(patcher.stop)
        picture = io.BytesIO()
        Image.new("RGB", (64, 48), "white").save(picture, format="PNG")
        self.picture = base64.b64encode(picture.getvalue()).decode()
        self.client = self.app.test_client()

    def load_adapter(self, folder, weight_name=None, **_kwargs):
        # As diffusers answers a file whose keys are no adapter's.
        from safetensors import safe_open
        with safe_open(str(Path(folder) / weight_name), framework="pt") as handle:
            keys = list(handle.keys())
        self.loaded.append(keys)
        if not any("lora" in key for key in keys):
            raise ValueError("Invalid LoRA checkpoint.")

    def test_the_stub_passes_every_check_made_before_it_is_read(self):
        self.assertEqual(self.scope["_ltx2_i2v_lora_path"](), self.root / self.scope["LTX2_I2V_LORA_NAME"])

    def test_an_adapter_that_cannot_be_loaded_stops_the_run_and_nothing_is_generated(self):
        response = self.client.post("/video", json={"prompt": "A harbour at dawn", "mode": "i2v", "image_base64": self.picture})
        self.assertEqual(response.status_code, 500, response.json)
        self.assertEqual(response.json["code"], "adapter_failed")
        self.assertIn("Invalid LoRA checkpoint", response.json["error"], "the loader's words, for Details")
        self.assertEqual(self.loaded, [["not_an_adapter"]], "the adapter on this device was not the one read")
        self.pipe.assert_not_called()
        self.genbus.error.assert_called_once()
        self.genbus.finish.assert_not_called()

    def test_text_to_video_loads_no_adapter_and_is_unchanged(self):
        self.client.post("/video", json={"prompt": "A harbour at dawn", "mode": "t2v"})
        self.pipelines["LTX2Pipeline"].from_pretrained.assert_called_once()
        self.pipelines["LTX2ImageToVideoPipeline"].from_pretrained.assert_not_called()
        self.pipe.load_lora_weights.assert_not_called()
        self.assertEqual(self.loaded, [])


class VideoTestRouteTest(unittest.TestCase):
    """The A/B route for Wan has no download of its own: it reads what is cached, or refuses."""

    def setUp(self):
        from flask import Flask, jsonify, request
        constants = [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                     and isinstance(node.targets[0], ast.Name)
                     and (node.targets[0].id.startswith("WAN_TEST_") or node.targets[0].id in ("WAN_CONFIG_FILES", "WAN_PINNED_FILES"))]
        self.app = Flask(__name__)
        self.connections = []
        self.genbus = mock.Mock(**{"new.side_effect": AssertionError("a refused request started a generation")})
        self.scope = scope = dict(
            app=self.app, request=request, jsonify=jsonify, math=math, datetime=datetime, date=date, Decimal=Decimal,
            Path=Path, Any=Any, Dict=Dict, List=List, Optional=Optional, Tuple=Tuple, genbus=self.genbus,
            _mps_clear_memory=mock.Mock(side_effect=AssertionError("a refused request freed the device")),
            DeviceManager=mock.Mock(**{"get_device.side_effect": AssertionError("a refused request reached the device")}),
        )
        body = constants + functions(TREE, "_json_sanitize", "_wan_test_missing", "wan_i2v_video_test")
        exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), scope)

        def connect(_socket, address):
            self.connections.append(address)
            raise OSError("no network in this test")
        self.cached = set()
        self.cache = mock.Mock(side_effect=lambda repo, filename: f"/cache/{repo}/{filename}" if (repo, filename) in self.cached else None)
        for patcher in (mock.patch.object(socket.socket, "connect", connect),
                        mock.patch("huggingface_hub.try_to_load_from_cache", self.cache)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def test_a_test_run_without_its_cached_files_refuses_and_fetches_nothing(self):
        for flag in ({}, {"auto_download": True}):
            with self.subTest(flag=flag):
                response = self.client.post("/video/test", json={"prompt": "A harbour at dawn", "image_base64": "aGk=", **flag})
                self.assertEqual(response.status_code, 412, response.json)
                self.assertEqual(response.json["error"], "assets_missing")
                self.assertIn("QuantStack/Wan2.2-I2V-A14B-GGUF/HighNoise/Wan2.2-I2V-A14B-HighNoise-Q2_K.gguf",
                              response.json["missing_files"])
        self.assertTrue(self.cache.called)
        self.assertEqual(self.connections, [], "a refused request opened a connection")

    def run_with_every_file_cached(self, load_error):
        """A run that passes the check, then meets `load_error` at its first load."""
        from unittest.mock import MagicMock
        self.cached = set(self.scope["WAN_TEST_FILES"])
        self.genbus.new.side_effect = None
        self.genbus.new.return_value = "generation"
        self.scope.update(_mps_clear_memory=mock.Mock(), DeviceManager=MagicMock(), torch=MagicMock(), gc=MagicMock(),
                          logger=mock.Mock(), io=__import__("io"), Image=MagicMock(), _decode_image_base64=lambda _: b"image")
        self.scope["DeviceManager"].get_device.return_value.type = "cpu"
        picture = self.scope["Image"].open.return_value.convert.return_value
        picture.size = (832, 480)
        picture.resize.return_value.crop.return_value = picture

        def download(**_kwargs):
            load_error()
        with mock.patch("huggingface_hub.hf_hub_download", download):
            return self.client.post("/video/test", json={"prompt": "A harbour at dawn", "image_base64": "aGk="})

    def test_a_file_gone_after_the_check_is_a_missing_model_not_a_failed_run(self):
        from huggingface_hub.errors import LocalEntryNotFoundError
        gguf = ("QuantStack/Wan2.2-I2V-A14B-GGUF", "HighNoise/Wan2.2-I2V-A14B-HighNoise-Q2_K.gguf")

        def removed():
            self.cached.discard(gguf)
            raise LocalEntryNotFoundError("Cannot find the requested file in the local cache")
        response = self.run_with_every_file_cached(removed)
        self.assertEqual(response.status_code, 409, response.json)
        self.assertEqual(response.json["code"], "model_missing")
        self.assertEqual(response.json["missing"], ["/".join(gguf)])
        self.genbus.error.assert_called_once()

        # A loader that names a file it cannot find, though every listed file is cached.
        def unlisted():
            raise FileNotFoundError("text_encoder/spiece.model")
        response = self.run_with_every_file_cached(unlisted)
        self.assertEqual((response.status_code, response.json["code"], response.json["missing"]), (409, "model_missing", []))
        self.assertEqual(self.connections, [])

    def test_a_source_image_that_cannot_be_read_is_the_requests_fault_not_a_missing_model(self):
        # A path to a picture that is not there once answered 409 model_missing, and the screen sent the reader to
        # Download Required for a model already on this device.
        self.cached = set(self.scope["WAN_TEST_FILES"])
        self.scope.update(logger=mock.Mock(), io=__import__("io"),
                          load_image=mock.Mock(side_effect=FileNotFoundError("/Users/someone/Pictures/gone.png")),
                          Image=mock.Mock(**{"open.side_effect": OSError("cannot identify image file")}),
                          _decode_image_base64=lambda _: b"not a picture")
        for request in ({"image_url": "/Users/someone/Pictures/gone.png"}, {"image_base64": "aGk="}):
            with self.subTest(request=sorted(request)):
                response = self.client.post("/video/test", json={"prompt": "A harbour at dawn", **request})
                self.assertEqual(response.status_code, 400, response.json)
                self.assertEqual(response.json, {"error": "invalid_image", "message": "The source image could not be read."})
        self.genbus.new.assert_not_called()
        self.assertEqual(self.connections, [])

    def test_any_other_failure_of_a_test_run_stays_a_failure(self):
        def failed():
            raise RuntimeError("out of memory")
        response = self.run_with_every_file_cached(failed)
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("code", response.json)

    def test_every_read_of_the_test_route_stays_on_this_device(self):
        route, = functions(TREE, "wan_i2v_video_test")
        reads = [call for call in ast.walk(route) if isinstance(call, ast.Call) and (
            (isinstance(call.func, ast.Attribute) and call.func.attr in LOADERS)
            or (isinstance(call.func, ast.Name) and call.func.id == "hf_hub_download"))]
        self.assertGreaterEqual(len(reads), 6)
        for call in reads:
            with self.subTest(line=call.lineno):
                local = [k for k in call.keywords if k.arg == "local_files_only"]
                self.assertTrue(local and isinstance(local[0].value, ast.Constant) and local[0].value.value is True,
                                f"line {call.lineno} may fetch from the Hub")


if __name__ == "__main__":
    unittest.main()
