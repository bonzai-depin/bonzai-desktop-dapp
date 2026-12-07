"""A text fine-tune starts from a base model that is already on this device.

The model a fine-tune starts from is listed under Download Required in the training view and is
downloaded only from there. A run whose base model is missing is refused and names it: it never
fetches the model from the Hub, starts no worker, and writes nothing beside the dataset.
"""
import ast
import hashlib
import math
import re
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
GUARD = ("_auto_download", "_ensure_files_present_or_start", "_cached_plan_for", "_plan_for", "_sf", "_expected_size", "_single_file_status",
         "_cached_repo_readiness", "_repo_readiness", "_repo_completeness", "repo_local_dir", "normalize_model_filename",
         "_json_sanitize", "_nonzero", "_has_any_weights", "_tokenizer_ok", "_training_record_path")
LOADERS = {"from_pretrained", "from_single_file", "load_config"}


def functions(tree, *names):
    found = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names}
    assert sorted(found) == sorted(names), sorted(set(names) - set(found))
    return [found[name] for name in names]


def constants(*names):
    return [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name) and node.targets[0].id in names]


class TrainingRefusalTest(unittest.TestCase):
    def setUp(self):
        from flask import Flask, jsonify, request
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        dataset = self.root / "datasets" / "notes"
        dataset.mkdir(parents=True)
        (dataset / "metadata.json").write_text('{"files": ["notes.txt"]}')
        (dataset / "notes.txt").write_text("A line to learn from.")
        self.before = sorted(self.root.rglob("*"))
        self.app = Flask(__name__)
        self.prefetch = mock.Mock(return_value={"json": {"status": "downloading"}, "http_status": 202})
        # Recorded, not raised: the size lookup swallows exceptions, so a raise would pass unseen.
        self.lookups = mock.Mock(side_effect=OSError("no network in this test"))
        self.threads = mock.Mock(side_effect=AssertionError("a refused run started a worker"))
        self.connections = []
        self.scope = dict(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.root, Path=Path, math=math, re=re,
            secrets=secrets, time=time, hashlib=hashlib, datetime=datetime, date=date, Decimal=Decimal, Any=Any,
            Dict=Dict, List=List, Optional=Optional, Tuple=Tuple, _plan_cache={}, _readiness_cache={}, _READINESS_TTL=30,
            DEFAULT_SPEC={"must_files": ["model_index.json"]}, KOKORO_REPO="hexgrad/Kokoro-82M", _hf_token=lambda: None,
            _start_prefetch_pipeline=self.prefetch, requests=mock.Mock(head=self.lookups),
            threading=mock.Mock(Thread=self.threads), logger=mock.Mock(),
        )
        body = constants("LLM_FINETUNE_MODELS", "EXPECTED_SIZES") + functions(TREE, *GUARD, "start_llm_finetuning")
        exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), self.scope)
        # The training repositories' completeness rules, as the service writes them in REPO_SPECS.
        specs, = [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                  and isinstance(node.targets[0], ast.Name) and node.targets[0].id == "REPO_SPECS"]
        training, = [value for key, value in zip(specs.value.keys, specs.value.values)
                     if key is None and "LLM_FINETUNE_MODELS" in ast.unparse(value)]
        self.scope["REPO_SPECS"] = eval(compile(ast.Expression(training), "diffuser", "eval"), self.scope)

        def connect(_socket, address):
            self.connections.append(address)
            raise OSError("no network in this test")
        patcher = mock.patch.object(socket.socket, "connect", connect)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def test_a_fine_tune_without_its_base_model_refuses_and_names_it(self):
        for key, repo in self.scope["LLM_FINETUNE_MODELS"].items():
            for flag in ({}, {"auto_download": False}, {"auto_download": "true"}, {"auto_download": 1}):
                with self.subTest(model=key, flag=flag):
                    response = self.client.post("/training/llm/start", json={"dataset_id": "notes", "base_model": key,
                                                                             "use_4bit": False, **flag})
                    self.assertEqual(response.status_code, 412, response.json)
                    self.assertEqual(response.json["error"], "assets_missing")
                    self.assertEqual([entry["repo"] for entry in response.json["missing_repos"]], [repo])
        self.prefetch.assert_not_called()
        self.lookups.assert_not_called()
        self.threads.assert_not_called()
        self.assertEqual(self.connections, [], "a refused run opened a connection")
        self.assertEqual(sorted(self.root.rglob("*")), self.before, "a refused run wrote to the model directory")

    def test_only_a_json_true_starts_the_download(self):
        response = self.client.post("/training/llm/start", json={"dataset_id": "notes", "base_model": "qwen3_5_0_8b",
                                                                 "use_4bit": False, "auto_download": True})
        self.assertEqual(response.status_code, 202)
        self.prefetch.assert_called_once_with("llm_training_qwen3_5_0_8b")
        self.threads.assert_not_called()

    def test_the_training_view_learns_which_base_models_are_on_this_device(self):
        info, = functions(TREE, "training_info")
        source = ast.unparse(info)
        self.assertIn("'pipeline': f'llm_training_{k}'", source)
        self.assertIn("'ready': bool(_cached_repo_readiness(v).get('ok'))", source)
        for key, repo in self.scope["LLM_FINETUNE_MODELS"].items():
            self.assertEqual(self.scope["_plan_for"](f"llm_training_{key}"), {"repos_to_fetch": [repo], "single_files": []})


class TrainingReadsLocalFilesTest(unittest.TestCase):
    def test_the_base_model_is_read_from_its_downloaded_folder_only(self):
        route, = functions(TREE, "start_llm_finetuning")
        loads = [call for call in ast.walk(route) if isinstance(call, ast.Call)
                 and isinstance(call.func, ast.Attribute) and call.func.attr in LOADERS]
        self.assertEqual(len(loads), 2)
        source = ast.unparse(route)
        self.assertIn("base_dir = str(repo_local_dir(LLM_FINETUNE_MODELS[base_model]))", source)
        self.assertIn("'local_files_only': True", source)
        self.assertNotIn("_hf_token", source, "a token is only sent to the Hub")
        for call in loads:
            with self.subTest(line=call.lineno):
                self.assertEqual(ast.unparse(call.args[0]), "base_dir")
        tokenizer = [call for call in loads if any(k.arg == "local_files_only" for k in call.keywords)]
        self.assertEqual(len(tokenizer), 1, "the tokenizer may reach the Hub")


if __name__ == "__main__":
    unittest.main()
