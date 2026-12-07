"""Readiness and Download Required never reach the network.

The screens ask /pipelines/plan what a model needs before anything downloads. That answer is read from
this device and the sizes pinned in diffuser.py: an unknown size stays unknown, and a pinned SHA-256
checks the file. A size probe on every visit would announce to a server which models a person is
looking at, and fail offline. This asks the plan for every pipeline it knows, with nothing on disk,
and fails on any request or connection.
"""
import ast
import builtins
import math
import socket
import sys
import tempfile
import time
import unittest
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
TREE = ast.parse((ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8"))
READINESS = ("pipelines_plan", "_cached_plan_for", "_plan_for", "_sf", "_spacy_wheel_entry", "_ltx2_i2v_lora_entry",
             "_expected_size", "_single_file_status", "_cached_repo_readiness", "_repo_readiness", "_repo_completeness",
             "_has_any_weights", "_tokenizer_ok", "_nonzero", "_is_valid_safetensors", "_is_valid_gguf",
             "repo_local_dir", "normalize_model_filename", "_json_sanitize")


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


class ReadinessOfflineTest(unittest.TestCase):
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
        scope.update(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.models, Path=Path, math=math, time=time,
            datetime=datetime, date=date, Decimal=Decimal, Any=Any, Dict=Dict, List=List, Optional=Optional,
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

    def test_pinned_files_show_their_sizes_before_anything_downloads(self):
        sizes = {}
        for name in ("video_fast", "video_enhance_realesrgan"):
            for entry in self.client.post("/pipelines/plan", json={"pipeline": name}).json["required_files"]:
                sizes[entry["name"]] = entry["expected_size"]
        self.assertEqual(sizes[self.scope["LTX2_I2V_LORA_NAME"]], self.scope["LTX2_I2V_LORA_SIZE"])
        self.assertEqual(sizes[self.scope["ESRGAN_X4_NAME"]], self.scope["ESRGAN_X4_SIZE"])
        self.assertEqual(sizes[self.scope["ESRGAN_X4_ANIME_NAME"]], self.scope["ESRGAN_X4_ANIME_SIZE"])
        self.assertOffline()


if __name__ == "__main__":
    unittest.main()
