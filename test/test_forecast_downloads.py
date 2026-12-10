"""The forecast reads TimesFM only from this device.

Without the checkpoint it refuses and lists it, so the forecaster can show it under Download Required:
it never fetches the model itself, never opens a connection, and writes nothing. With the checkpoint it
loads that file, never a Hugging Face repository id.
"""
import ast
import json
import os
import math
import socket
import sys
import tempfile
import time
import types
import unittest
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from unittest import mock

# Imported before any test patches sys.modules, which would unload it again.
import numpy

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
TREE = ast.parse((ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8"))
FUNCTIONS = ("forecast_timeseries", "_get_timesfm", "_timesfm_checkpoint", "_auto_download", "_ensure_files_present_or_start",
             "_cached_plan_for", "_plan_for", "_cached_repo_readiness", "_repo_readiness", "_repo_completeness", "_pinned_repo_file_state",
             "_repo_pinned_files", "_named", "_weights_header_ok", "_verified_marker", "_verified_marker_path", "_pinned_bytes_damaged", "_listed_bytes",
             "repo_local_dir", "_json_sanitize", "_nonzero", "normalize_model_filename")
SERIES = [float(n) for n in range(32)]


class ForecastDownloadTest(unittest.TestCase):
    def setUp(self):
        from flask import Flask, jsonify, request
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        hub = tempfile.TemporaryDirectory()
        self.addCleanup(hub.cleanup)
        found = {node.name: node for node in TREE.body if isinstance(node, ast.FunctionDef) and node.name in FUNCTIONS}
        self.assertEqual(sorted(found), sorted(FUNCTIONS))
        constants = [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                     and isinstance(node.targets[0], ast.Name)
                     and node.targets[0].id in ("REPO_SPECS", "DEFAULT_SPEC", "_TIMESFM_CACHE", "PINNED_REPO_FILES")]
        # The module's literal constants, which the specifications and the plan are written with.
        literals = {}
        for node in TREE.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                try:
                    literals[node.targets[0].id] = ast.literal_eval(node.value)
                except ValueError:
                    pass
        self.app = Flask(__name__)
        self.prefetch = mock.Mock(return_value={"json": {"status": "downloading"}, "http_status": 202})
        self.connections = []
        device = types.SimpleNamespace(type="cpu")
        self.scope = dict(
            literals, app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.root, Path=Path, math=math,
            time=time, json=json, datetime=datetime, date=date, Decimal=Decimal, Any=Any, Dict=Dict, List=List, Optional=Optional, Tuple=Tuple,
            _plan_cache={}, _readiness_cache={}, _READINESS_TTL=30, KOKORO_REPO="hexgrad/Kokoro-82M",
            _start_prefetch_pipeline=self.prefetch, logger=mock.Mock(),
            DeviceManager=mock.Mock(**{"get_device.return_value": device}),
        )
        exec(compile(ast.Module(body=constants + [found[name] for name in FUNCTIONS], type_ignores=[]), "diffuser", "exec"), self.scope)
        # An empty Hugging Face cache: an earlier install left nothing there either. huggingface_hub reads where its
        # cache is when it is first imported, which an earlier test may have done: its constant is set as well, or
        # the forecast would find this computer's own cache and load what it holds.
        import huggingface_hub.constants as hub_constants
        for patcher in (mock.patch.dict("os.environ", {"HF_HUB_CACHE": hub.name, "HF_HOME": hub.name}),
                        mock.patch.object(hub_constants, "HF_HUB_CACHE", hub.name),
                        mock.patch.object(socket.socket, "connect", self.connect)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def connect(self, _socket, address):
        self.connections.append(address)
        raise OSError("no network in this test")

    def files(self):
        return sorted(str(path.relative_to(self.root)) for path in self.root.rglob("*") if path.is_file())

    def test_a_forecast_without_the_checkpoint_refuses_instead_of_downloading(self):
        loader = types.ModuleType("timesfm")
        loader.TimesFm = mock.Mock(side_effect=AssertionError("a refused forecast loaded the model"))
        with mock.patch.dict(sys.modules, {"timesfm": loader}):
            for flag in ({}, {"auto_download": False}, {"auto_download": "true"}):
                with self.subTest(flag=flag):
                    response = self.client.post("/forecast", json={"series": SERIES, "horizon": 7, **flag})
                    self.assertEqual(response.status_code, 412, response.json)
                    self.assertEqual(response.json["error"], "assets_missing")
                    self.assertEqual([entry["repo"] for entry in response.json["missing_repos"]], ["google/timesfm-2.0-500m-pytorch"])
        self.prefetch.assert_not_called()
        self.assertEqual(self.connections, [], "a refused forecast opened a connection")
        self.assertEqual(self.files(), [], "a refused forecast wrote to the model directory")

    def test_only_a_json_true_starts_the_download(self):
        self.assertEqual(self.client.post("/forecast", json={"series": SERIES, "auto_download": True}).status_code, 202)
        self.prefetch.assert_called_once_with("forecast")

    def test_the_downloaded_checkpoint_is_the_one_loaded(self):
        checkpoint = self.root / "repos" / "google__timesfm-2.0-500m-pytorch" / "torch_model.ckpt"
        checkpoint.parent.mkdir(parents=True)
        # At its pinned size, sparse: readiness counts a checkpoint cut short as missing, as Verify counts it damaged.
        with open(checkpoint, "wb") as stream:
            stream.truncate(self.scope["PINNED_REPO_FILES"]["google/timesfm-2.0-500m-pytorch"]["torch_model.ckpt"][0])
        if getattr(os.stat(checkpoint), "st_blocks", 1 << 40) * 512 > (1 << 20):
            self.skipTest("this file system writes every byte of a sparse file")
        model = mock.Mock()
        model.forecast.return_value = ([numpy.zeros(128)], [numpy.zeros((128, 10))])
        loader = types.ModuleType("timesfm")
        loader.TimesFm, loader.TimesFmHparams, loader.TimesFmCheckpoint = mock.Mock(return_value=model), mock.Mock(), mock.Mock()
        with mock.patch.dict(sys.modules, {"timesfm": loader}):
            response = self.client.post("/forecast", json={"series": SERIES, "horizon": 7})
        self.assertEqual(response.status_code, 200, response.json)
        self.assertEqual(len(response.json["forecast"]), 7)
        loader.TimesFmCheckpoint.assert_called_once_with(path=str(checkpoint))
        self.assertEqual(self.connections, [])


if __name__ == "__main__":
    unittest.main()
