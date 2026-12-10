"""A designed voice reads its Kokoro seed from this device only.

Voice design and persona voices seed Chatterbox with a Kokoro speaker. Kokoro's files come through
Download Required like Chatterbox's: a request without them is refused and lists them, and the
seed never makes the library fetch its weights or voices from the Hub while it runs.
"""
import ast
import gc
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

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
import kokoro_assets  # noqa: E402

DIFFUSER = (ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8")
TREE = ast.parse(DIFFUSER)
GUARD = ("_auto_download", "_ensure_files_present_or_start", "_cached_plan_for", "_plan_for", "_sf", "_expected_size", "_single_file_status",
         "_cached_repo_readiness", "_repo_readiness", "_repo_completeness", "_pinned_repo_file_state", "repo_local_dir", "normalize_model_filename",
         "_json_sanitize", "_nonzero", "_chatterbox_language_code", "_listed_bytes")
ROUTES = {
    "/audio/quality/design": ("audio_quality_design", {"text": "Hello there", "instruct": "Female, warm and calm"}),
    "/audio/quality/persona": ("audio_quality_persona",
                               {"text": "Hello there", "persona": {"voice_id": "guide", "instruct": "Male, warm"}}),
}


def functions(tree, *names):
    found = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names}
    assert sorted(found) == sorted(names), sorted(set(names) - set(found))
    return [found[name] for name in names]


def adapter_class():
    return [node for node in TREE.body if isinstance(node, ast.ClassDef) and node.name == "_ChatterboxAdapter"]


class VoiceDesignRefusalTest(unittest.TestCase):
    def setUp(self):
        from flask import Flask, jsonify, request
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / "models"
        self.root.mkdir()
        constants = [node for node in TREE.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                     and isinstance(node.targets[0], ast.Name)
                     and node.targets[0].id in ("CHATTERBOX_REPO", "KOKORO_VOICES", "EXPECTED_SIZES", "LISTED_REPO_FILES")]
        self.app = Flask(__name__)
        self.prefetch = mock.Mock(return_value={"json": {"status": "downloading"}, "http_status": 202})
        # Recorded, not raised: the size lookup swallows exceptions, so a raise would pass unseen.
        self.lookups = mock.Mock(side_effect=OSError("no network in this test"))
        self.kokoro = mock.Mock(side_effect=AssertionError("Kokoro was loaded without its files"))
        self.connections = []
        self.tagger_installed = True
        self.scope = dict(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.root, FILES_DIR=Path(folder.name) / "files",
            Path=Path, math=math, secrets=secrets, time=time, datetime=datetime, date=date, Decimal=Decimal, Any=Any,
            Dict=Dict, List=List, Optional=Optional, Tuple=Tuple, gc=gc, re=re, hashlib=hashlib, np=np,
            _plan_cache={}, _readiness_cache={}, _READINESS_TTL=30, REPO_SPECS={},
            DEFAULT_SPEC={"must_files": ["model_index.json"]}, _hf_token=lambda: None,
            KOKORO_REPO=kokoro_assets.KOKORO_REPO, KokoroModelMissing=kokoro_assets.KokoroModelMissing,
            SPACY_WHEEL_FILE=kokoro_assets.SPACY_WHEEL_FILE, SPACY_WHEEL_URL=kokoro_assets.SPACY_WHEEL_URL,
            kokoro_assets_for=kokoro_assets.assets_for, kokoro_missing_files=kokoro_assets.missing_repo_files,
            kokoro_repo_files=kokoro_assets.repo_files, kokoro_tagger_installed=lambda _dir: self.tagger_installed,
            _start_prefetch_pipeline=self.prefetch, requests=mock.Mock(head=self.lookups), _mps_clear_memory=lambda: None,
            _voice_prompt_cache={}, _load_kokoro_pipeline=self.kokoro, logger=mock.Mock(),
            genbus=mock.Mock(), DeviceManager=mock.Mock(),
        )
        body = constants + functions(TREE, *GUARD, *[name for name, _ in ROUTES.values()]) + adapter_class()
        exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), self.scope)
        # A seed made by the real adapter method: only the cloning model it hands off to is stood in for.
        self.scope["_load_chatterbox_tts"] = lambda: object.__new__(self.scope["_ChatterboxAdapter"])

        def connect(_socket, address):
            self.connections.append(address)
            raise OSError("no network in this test")
        for patcher in (mock.patch.object(socket.socket, "connect", connect),
                        # A copy an earlier install left in the Hugging Face cache would count as present.
                        mock.patch("huggingface_hub.try_to_load_from_cache", return_value=None)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def assertNothingFetched(self):
        self.prefetch.assert_not_called()
        self.lookups.assert_not_called()
        self.kokoro.assert_not_called()
        self.assertEqual(self.connections, [], "a refused request opened a connection")
        self.assertEqual(list(self.root.rglob("*")), [], "a refused request wrote to the model directory")

    def test_a_voice_without_kokoro_refuses_and_lists_it(self):
        for path, (_, body) in ROUTES.items():
            for flag in ({}, {"auto_download": False}, {"auto_download": "true"}, {"auto_download": 1}):
                with self.subTest(path=path, flag=flag):
                    response = self.client.post(path, json={**body, **flag})
                    self.assertEqual(response.status_code, 412, response.json)
                    self.assertEqual(response.json["error"], "assets_missing")
                    self.assertIn(kokoro_assets.KOKORO_REPO, [entry["repo"] for entry in response.json["missing_repos"]])
        self.scope["genbus"].new.assert_not_called()
        self.assertNothingFetched()

    def test_only_a_json_true_starts_the_download(self):
        for path, (pipeline, body) in ROUTES.items():
            with self.subTest(path=path):
                self.prefetch.reset_mock()
                self.assertEqual(self.client.post(path, json={**body, "auto_download": True}).status_code, 202)
                self.prefetch.assert_called_once_with(pipeline)

    def test_design_and_persona_plans_carry_kokoro_and_its_tagger(self):
        plan_for = self.scope["_plan_for"]
        for pipeline in ("audio_quality_design", "audio_quality_persona", "chatterbox_design", "chatterbox_persona",
                         "qwen3_tts_design", "qwen3_tts_persona"):
            with self.subTest(pipeline=pipeline):
                plan = plan_for(pipeline)
                self.assertEqual(plan["repos_to_fetch"], [self.scope["CHATTERBOX_REPO"], kokoro_assets.KOKORO_REPO])
                self.assertEqual(plan["single_files"], [])
        # Cloning a recorded voice needs no Kokoro speaker.
        self.assertEqual(plan_for("audio_quality_clone")["repos_to_fetch"], [self.scope["CHATTERBOX_REPO"]])

    def persona(self, persona, **extra):
        return self.client.post("/audio/quality/persona",
                                json={"text": "Hello there", "persona": {"voice_id": "guide", **persona}, **extra})

    def test_only_a_persona_it_designs_needs_kokoro(self):
        # A companion that speaks with its saved voice must not wait on a speaker it never reads.
        asked = mock.Mock(return_value=("refused", 412))
        self.scope["_ensure_files_present_or_start"] = asked
        cases = (
            ("a new voice", {"instruct": "Male, warm"}, {}, False, "audio_quality_persona"),
            ("a cached voice", {}, {}, True, "audio_quality_clone"),
            ("a cached voice designed again", {"instruct": "Male, warm"}, {"force_redesign": True}, True,
             "audio_quality_persona"),
            ("a restored sample", {"restore_sample": "UklGRg=="}, {}, False, "audio_quality_clone"),
            ("a restored sample over a redesign", {"instruct": "Male, warm", "restore_sample": "UklGRg=="},
             {"force_redesign": True}, True, "audio_quality_clone"),
        )
        for name, persona, extra, cached, pipeline in cases:
            with self.subTest(name):
                asked.reset_mock()
                self.scope["_voice_prompt_cache"].clear()
                if cached:
                    self.scope["_voice_prompt_cache"]["guide"] = {"prompt": "saved"}
                self.assertEqual(self.persona(persona, **extra).status_code, 412)
                asked.assert_called_once_with(pipeline, auto_download=False)

    def test_a_saved_voice_lists_chatterbox_alone(self):
        self.tagger_installed = False
        self.scope["_voice_prompt_cache"]["guide"] = {"prompt": "saved"}
        for persona in ({}, {"restore_sample": "UklGRg=="}):
            with self.subTest(persona=persona):
                response = self.persona(persona)
                self.assertEqual(response.status_code, 412, response.json)
                self.assertEqual([entry["repo"] for entry in response.json["missing_repos"]],
                                 [self.scope["CHATTERBOX_REPO"]])
                self.assertEqual(response.json["missing_files"], [])
        self.assertNothingFetched()

    def test_a_sample_it_cannot_read_designs_and_then_asks_for_kokoro(self):
        refusals = iter([None, ("refused", 412)])
        asked = mock.Mock(side_effect=lambda *_args, **_kwargs: next(refusals))
        self.scope["_ensure_files_present_or_start"] = asked
        response = self.persona({"instruct": "Male, warm", "restore_sample": "bm90IGF1ZGlv"})
        self.assertEqual(response.status_code, 412)
        self.assertEqual([call.args[0] for call in asked.call_args_list], ["audio_quality_clone", "audio_quality_persona"])
        self.scope["genbus"].error.assert_called_once()
        self.kokoro.assert_not_called()

    def test_a_kokoro_file_gone_after_the_check_refuses_without_fetching(self):
        # The guard passed, then a voice file went missing: the seed names it instead of asking the Hub.
        self.scope["_ensure_files_present_or_start"] = lambda *_args, **_kwargs: None
        for path, (pipeline, body) in ROUTES.items():
            with self.subTest(path=path):
                response = self.client.post(path, json=body)
                self.assertEqual(response.status_code, 409, response.json)
                self.assertEqual(response.json["code"], "model_missing")
                self.assertEqual(response.json["pipeline"], pipeline)
                self.assertIn(kokoro_assets.KOKORO_MODEL_FILE, response.json["missing"])
        self.assertNothingFetched()


class SeedReadsLocalFilesTest(unittest.TestCase):
    def test_kokoro_is_never_built_without_its_checked_files(self):
        loader, = functions(TREE, "_load_kokoro_pipeline")
        self.assertEqual([arg.arg for arg in loader.args.args], ["assets"])
        self.assertEqual(loader.args.defaults, [], "a caller could load Kokoro without checking its files")
        builds = [call for call in ast.walk(loader) if isinstance(call, ast.Call)
                  and isinstance(call.func, ast.Name) and call.func.id == "KPipeline"]
        self.assertTrue(builds)
        for call in builds:
            self.assertIn("model", [k.arg for k in call.keywords], f"line {call.lineno} lets KPipeline fetch its weights")

    def test_every_kokoro_voice_is_read_from_a_file(self):
        # A voice given by name is fetched from the Hub on first use; a path is read from disk.
        callers = [node for node in ast.walk(TREE) if isinstance(node, ast.FunctionDef)
                   and any(isinstance(c, ast.Call) and isinstance(c.func, ast.Name) and c.func.id == "_load_kokoro_pipeline"
                           for c in ast.walk(node))]
        self.assertEqual(sorted(node.name for node in callers), ["audio_turbo_kokoro", "generate_voice_design"])
        for node in callers:
            with self.subTest(function=node.name):
                loads = [c for c in ast.walk(node) if isinstance(c, ast.Call) and isinstance(c.func, ast.Name)
                         and c.func.id == "_load_kokoro_pipeline"]
                self.assertTrue(all(c.args for c in loads), f"{node.name} loads Kokoro without its files")
                voices = [k.value for c in ast.walk(node) if isinstance(c, ast.Call) and isinstance(c.func, ast.Name)
                          and c.func.id == "pipeline" for k in c.keywords if k.arg == "voice"]
                self.assertTrue(voices)
                for voice in voices:
                    self.assertEqual(ast.unparse(voice), "str(assets['voice'])", f"{node.name} names a voice for the Hub")


if __name__ == "__main__":
    unittest.main()
