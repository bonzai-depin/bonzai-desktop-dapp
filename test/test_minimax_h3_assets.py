import re
import ast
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
from typing import Any, Dict, List, Optional
from unittest import mock


ROOT = Path(__file__).parents[1]
DIFFUSER = (ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8")
PACKAGE = (ROOT / "package.json").read_text(encoding="utf-8")
sys.path.insert(0, str(ROOT / "src" / "server"))


class MiniMaxH3AssetContractTest(unittest.TestCase):
    def test_local_hybrid_replaces_only_transformer_and_plan_refreshes(self):
        tree=ast.parse(DIFFUSER)
        nodes=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in ('_plan_for','_cached_plan_for')]
        constants={}
        for node in tree.body:
            if isinstance(node,ast.Assign) and len(node.targets)==1 and isinstance(node.targets[0],ast.Name):
                key=node.targets[0].id
                if key.startswith('MINIMAX_H3_'):
                    try: constants[key]=ast.literal_eval(node.value)
                    except (ValueError,TypeError): pass
        for key in ('TRANSFORMER','TEXT_ENCODER','VIDEO_VAE','AUDIO_VAE'):
            constants['MINIMAX_H3_'+key+'_URL']='https://example.invalid/'+key
        with tempfile.TemporaryDirectory() as folder:
            scope={**constants,'MODEL_DIR':Path(folder),'Dict':dict,'Any':object,'_plan_cache':{},'_sf':lambda name,url: {'name':name,'url':url}}
            exec(compile(ast.Module(body=nodes,type_ignores=[]),'<plan>','exec'),scope)
            gguf=scope['_cached_plan_for']('video_sota')
            hybrid=Path(folder)/constants['MINIMAX_H3_HYBRID_NAME'];hybrid.touch()
            local=scope['_cached_plan_for']('video_sota')
            self.assertEqual(local['single_files'][0]['name'],'h3_hybrid.safetensors')
            self.assertEqual(local['single_files'][0]['url'],'')
            self.assertEqual(local['single_files'][1:],gguf['single_files'][1:])
            hybrid.unlink()
            self.assertEqual(scope['_cached_plan_for']('video_sota'),gguf)

    def test_sota_endpoint_and_pipeline_are_wired(self):
        self.assertIn('@app.route("/video/sota", methods=["POST"])', DIFFUSER)
        self.assertIn('"video_sota", auto_download=', DIFFUSER)

    def test_requested_unsloth_quant_and_vaes_are_explicit_downloads(self):
        expected = {
            "MINIMAX_H3_GGUF_REPO": "unsloth/MiniMax-H3-GGUF",
            "MINIMAX_H3_TRANSFORMER_NAME": "minimax_h3_fl2va_pruned-ud-q2_k_xl.gguf",
            "MINIMAX_H3_TEXT_ENCODER_NAME": "qwen3vl_32b_minimax_h3-q2_k_m.gguf",
            "MINIMAX_H3_VIDEO_VAE_NAME": "minimax_h3_video_vae_fp16.safetensors",
            "MINIMAX_H3_AUDIO_VAE_NAME": "minimax_h3_audio_vae_fp32.safetensors",
            "MINIMAX_H3_LORA_NAME": "h3_lora.safetensors",
        }
        for name, value in expected.items():
            self.assertRegex(DIFFUSER, rf'(?m)^{name} = "{re.escape(value)}"$', name)

        for name in (
            "MINIMAX_H3_TRANSFORMER_NAME",
            "MINIMAX_H3_TEXT_ENCODER_NAME",
            "MINIMAX_H3_VIDEO_VAE_NAME",
            "MINIMAX_H3_AUDIO_VAE_NAME",
        ):
            self.assertIn(f"_sf({name},", DIFFUSER)

        self.assertNotIn("MINIMAX_H3_ACCELERATOR_NAME", DIFFUSER)
        self.assertNotIn("MINIMAX_H3_HYPERFLOW_SIGMAS", DIFFUSER)
        self.assertNotIn("h3_extra.safetensors", DIFFUSER)
        self.assertNotIn("MINIMAX_H3_EXTRA_LORA", DIFFUSER)
        self.assertNotIn("h3_more.safetensors", DIFFUSER)
        # The motion LoRA is mirrored by BonzAI, so the plan downloads it with the other files.
        self.assertIn("_sf(MINIMAX_H3_LORA_NAME,", DIFFUSER)
        self.assertNotIn("h3_turbo.safetensors", DIFFUSER)
        self.assertIn("MODEL_DIR / MINIMAX_H3_LORA_NAME", DIFFUSER)
        self.assertIn("MINIMAX_H3_LORA_STRENGTH = 0.5", DIFFUSER)
        self.assertIn('"loras": h3_applied_loras', DIFFUSER)
        self.assertIn('MINIMAX_H3_SAMPLER = "euler_ancestral"', DIFFUSER)
        self.assertIn('MINIMAX_H3_SCHEDULER = "simple"', DIFFUSER)
        self.assertIn("MINIMAX_H3_GUIDANCE_SCALE = 1.0", DIFFUSER)
        self.assertIn("_install_h3_euler_ancestral_scheduler(pipe.scheduler, seed + 1)", DIFFUSER)
        self.assertIn("_install_h3_euler_ancestral_scheduler(pipe.audio_scheduler, seed + 2)", DIFFUSER)
        self.assertIn('"schedule": MINIMAX_H3_SCHEDULER', DIFFUSER)
        self.assertIn("requested_steps < 4 or requested_steps > 8", DIFFUSER)

    def test_sota_ui_keeps_the_local_lora_preset_backend_only(self):
        video_ui = (ROOT / "src" / "components" / "GenerativeVideo.vue").read_text(encoding="utf-8")
        self.assertNotIn("useH3Lora", video_ui)
        self.assertNotIn("useH3Extra", video_ui)
        self.assertNotIn("Local adapters", video_ui)
        self.assertNotIn('sampler: "euler_ancestral"', video_ui)
        self.assertIn('default_sampler = "euler" if hybrid_checkpoint', DIFFUSER)
        self.assertIn("guidance_scale: 1", video_ui)

    def test_h3_reports_each_denoising_step(self):
        self.assertIn("def _attach_h3_step_progress(", DIFFUSER)
        self.assertIn('f"generating video and audio ({current}/{total})"', DIFFUSER)

    def test_h3_audio_is_peak_protected_before_aac_export(self):
        self.assertIn("def _prepare_h3_audio_for_export(audio):", DIFFUSER)
        self.assertIn('audio=export_audio', DIFFUSER)
        self.assertIn('"audio_export_gain": audio_metrics["export_gain"]', DIFFUSER)

    def test_official_repo_download_is_metadata_only(self):
        start = DIFFUSER.index("if repo_id == MINIMAX_H3_REPO:")
        end = DIFFUSER.index("    return None", start)
        patterns = DIFFUSER[start:end]
        self.assertIn('"vae/config.json"', patterns)
        self.assertIn('"audio_vae/config.json"', patterns)
        self.assertNotIn('"vae/**"', patterns)
        self.assertNotIn('"audio_vae/**"', patterns)

    def test_diffusers_components_load_from_the_downloaded_local_repo(self):
        start = DIFFUSER.index("def minimax_h3_video():")
        end = DIFFUSER.index('@app.route("/video/quality"', start)
        endpoint = DIFFUSER[start:end]
        self.assertEqual(endpoint.count("pretrained_model_name_or_path=str(official_dir)"), 3)
        self.assertEqual(endpoint.count("local_files_only=True"), 3)

    def test_q2_k_xl_uses_the_diffusers_modular_pipeline(self):
        self.assertIn("load_h3_transformer(transformer_path", DIFFUSER)
        self.assertIn('_minimax_h3_phase(["denoise"])', DIFFUSER)
        self.assertIn('"runtime": "diffusers"', DIFFUSER)
        self.assertNotIn("def _run_h3_native(", DIFFUSER)
        self.assertNotIn("stable-diffusion.cpp", DIFFUSER)
        self.assertNotIn('"build:h3-runtime"', PACKAGE)

    def test_public_step_count_maps_to_actual_transformer_evaluations(self):
        self.assertIn("num_inference_steps=steps + 1", DIFFUSER)
        self.assertIn('"num_inference_steps": steps', DIFFUSER)



class MiniMaxH3DownloadConsentTest(unittest.TestCase):
    """H3 is about 27 GB: a generation downloads it only when the request asks, otherwise it refuses and lists what is missing."""

    ROUTE = ("minimax_h3_video", "_auto_download", "_h3_image_canvas", "_ensure_files_present_or_start", "_cached_plan_for", "_plan_for",
             "_sf", "_pinned_hub_url", "_hub_revision", "_expected_size", "_single_file_status", "_cached_repo_readiness", "_repo_readiness",
             "_repo_completeness", "_pinned_repo_file_state", "repo_local_dir", "normalize_model_filename", "_json_sanitize", "_nonzero",
             "_listed_bytes")

    def setUp(self):
        from flask import Flask, jsonify, request
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        tree = ast.parse(DIFFUSER)
        constants = [node for node in tree.body if isinstance(node, ast.Assign) and len(node.targets) == 1
                     and isinstance(node.targets[0], ast.Name)
                     and (node.targets[0].id.startswith("MINIMAX_H3_") or node.targets[0].id in ("EXPECTED_SIZES", "EXPECTED_SHA256", "HUB_REVISIONS", "PREVIOUS_SIZES"))]
        functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in self.ROUTE]
        self.assertEqual(sorted(node.name for node in functions), sorted(self.ROUTE))
        self.app = Flask(__name__)
        self.prefetch = mock.Mock(return_value={"json": {"status": "downloading", "pipeline_id": "video_sota"}, "http_status": 202})
        # Recorded, not raised: the size lookup swallows exceptions, so a raise would pass unseen.
        self.lookups = mock.Mock(side_effect=OSError("no network in this test"))
        self.connections = []
        scope = dict(
            app=self.app, request=request, jsonify=jsonify, MODEL_DIR=self.root, Path=Path, re=re,
            math=math, secrets=secrets, time=time, datetime=datetime, date=date, Decimal=Decimal, Any=Any, Dict=Dict, List=List, Optional=Optional,
            _plan_cache={}, _readiness_cache={}, _READINESS_TTL=30, REPO_SPECS={},
            DEFAULT_SPEC={"must_files": ["model_index.json"]}, KOKORO_REPO="hexgrad/Kokoro-82M",
            _hf_token=lambda: None, _start_prefetch_pipeline=self.prefetch,
            requests=mock.Mock(head=self.lookups),
            DeviceManager=mock.Mock(**{"get_device.side_effect": AssertionError("a refused request reached the device")}),
        )
        exec(compile(ast.Module(body=constants + functions, type_ignores=[]), "diffuser", "exec"), scope)
        # Any connection, by any library, is recorded and fails the test.
        def connect(_socket, address):
            self.connections.append(address)
            raise OSError("no network in this test")
        patcher = mock.patch.object(socket.socket, "connect", connect)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = self.app.test_client()

    def generate(self, **options):
        return self.client.post("/video/sota", json={"prompt": "A lantern boat on a lake", "license_accepted": True, **options})

    def test_a_generation_without_the_flag_refuses_and_lists_every_missing_file(self):
        response = self.generate()
        self.assertEqual(response.status_code, 412, response.json)
        self.assertEqual(response.json["error"], "assets_missing")
        self.assertEqual({entry["name"] for entry in response.json["missing_files"]}, {
            "minimax_h3_fl2va_pruned-ud-q2_k_xl.gguf", "qwen3vl_32b_minimax_h3-q2_k_m.gguf",
            "minimax_h3_video_vae_fp16.safetensors", "minimax_h3_audio_vae_fp32.safetensors", "h3_lora.safetensors",
        })
        self.assertEqual([entry["repo"] for entry in response.json["missing_repos"]], ["MiniMaxAI/MiniMax-H3"])
        self.prefetch.assert_not_called()
        self.lookups.assert_not_called()
        self.assertEqual(self.connections, [], "a refused request opened a connection")
        self.assertEqual(list(self.root.rglob("*")), [], "a refused request wrote to the model directory")

    def test_only_a_json_true_starts_the_download(self):
        for value in (False, None, "true", 1, "yes"):
            with self.subTest(auto_download=value):
                self.assertEqual(self.generate(auto_download=value).status_code, 412)
        self.prefetch.assert_not_called()
        response = self.generate(auto_download=True)
        self.assertEqual(response.status_code, 202, response.json)
        self.prefetch.assert_called_once_with("video_sota")


if __name__ == "__main__":
    unittest.main()
