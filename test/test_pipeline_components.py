"""Every component a pipeline reads from a downloaded folder is downloaded, and checked before it is read.

The generation routes load their models from the folders the downloader fills, with local_files_only. A
component the download leaves out, or that readiness does not check, passes Download Required and then
fails the generation: LTX-2 once read a text encoder it never downloaded. This reads every load in
diffuser.py and holds each one to its repository's download patterns and readiness spec. The LTX-2 files
are pinned to their Hub sizes, so a shard cut short by an interrupted download is reported as missing.
"""
import ast
import builtins
import json
import os
import sys
import tempfile
import unittest
from fnmatch import fnmatch
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
DIFFUSER = (ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8")
TREE = ast.parse(DIFFUSER)
LOADERS = {"from_pretrained", "from_single_file", "load_config"}
# Modules diffuser.py imports names from that load nothing heavy, so the specs can use the real names.
LIGHT_MODULES = {"kokoro_assets"}

# The components each pipeline class cannot be built without (diffusers 0.44: the signature keys less
# `_optional_components`). `test_the_component_table_matches_diffusers` keeps this table honest.
REQUIRED_COMPONENTS = {
    "LTX2Pipeline": {"audio_vae", "connectors", "scheduler", "text_encoder", "tokenizer", "transformer", "vae", "vocoder"},
    "LTX2ImageToVideoPipeline": {"audio_vae", "connectors", "scheduler", "text_encoder", "tokenizer", "transformer", "vae", "vocoder"},
    "StableDiffusionXLPipeline": {"scheduler", "unet", "vae"},
    "StableDiffusionXLImg2ImgPipeline": {"scheduler", "unet", "vae"},
    "ZImagePipeline": {"scheduler", "text_encoder", "tokenizer", "transformer", "vae"},
    "WanImageToVideoPipeline": {"scheduler", "text_encoder", "tokenizer", "vae"},
    "QwenImage21Pipeline": {"processor", "scheduler", "text_encoder", "transformer", "vae"},
    "AceStepPipeline": {"condition_encoder", "scheduler", "text_encoder", "tokenizer", "transformer", "vae"},
}
# A fine-tune picks its pipeline from the base model's own index, which this file cannot see.
UNCHECKED_CLASSES = {"AutoPipelineForText2Image"}
NOT_WEIGHTS = {"scheduler", "tokenizer", "tokenizer_2", "processor", "feature_extractor", "image_processor"}
# The test route reads what an earlier run left in the Hugging Face cache, never a downloaded folder: its own
# file list is its check, and `test_the_cache_route_checks_every_file_it_reads` holds it to its loads.
CACHE_ROUTES = {"wan_i2v_video_test"}


def module_scope() -> Dict[str, Any]:
    """The module's literal constants, its repository specs and its download patterns."""
    scope: Dict[str, Any] = {"Optional": Optional, "List": List, "Dict": Dict, "Any": Any}
    for node in TREE.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            try:
                scope[node.targets[0].id] = ast.literal_eval(node.value)
            except ValueError:
                pass
    wanted = {"REPO_SPECS", "WHOLE_REPOS", "WAN_TEST_FILES", "_sdxl_patterns", "allow_patterns_for_repo"}
    body = [node for node in TREE.body
            if (isinstance(node, ast.ImportFrom) and node.module in LIGHT_MODULES)
            or (isinstance(node, ast.FunctionDef) and node.name in wanted)
            or (isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name) and node.targets[0].id in wanted)]
    # Names the pattern chain compares against but this file imports: a stand-in no repository id equals.
    for node in body:
        for name in ast.walk(node):
            if isinstance(name, ast.Name) and isinstance(name.ctx, ast.Load) and name.id not in scope \
                    and not hasattr(builtins, name.id) and name.id not in wanted:
                scope[name.id] = f"<{name.id}>"
    exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), scope)
    return scope


def repos_of(expr, local: Dict[str, List[str]], scope: Dict[str, Any]) -> List[str]:
    """The repository ids an expression names: a constant, `repo_local_dir(...)`, `str(...)` or a local."""
    if isinstance(expr, ast.Call) and isinstance(expr.func, ast.Name) and expr.func.id in ("str", "repo_local_dir") and expr.args:
        return repos_of(expr.args[0], local, scope)
    if isinstance(expr, ast.IfExp):
        return repos_of(expr.body, local, scope) + repos_of(expr.orelse, local, scope)
    if isinstance(expr, ast.Name):
        if expr.id in local:
            return local[expr.id]
        value = scope.get(expr.id)
        if isinstance(value, str) and "/" in value and not value.startswith(("http", "/")):
            return [value]
    return []


def subfolders_of(call, function) -> List[str]:
    """The literal subfolder a load names, or each value of the loop variable it names."""
    for keyword in call.keywords:
        if keyword.arg != "subfolder":
            continue
        if isinstance(keyword.value, ast.Constant):
            return [keyword.value.value]
        if isinstance(keyword.value, ast.Name):
            for loop in ast.walk(function):
                if isinstance(loop, ast.For) and isinstance(loop.target, ast.Name) and loop.target.id == keyword.value.id:
                    return list(ast.literal_eval(loop.iter))
        raise AssertionError(f"line {call.lineno}: a subfolder this test cannot read")
    return []


def loads(scope: Dict[str, Any], only=None):
    """Every (line, repo, what, component, kind) a loader in diffuser.py reads from a repository folder.

    `only` scans those functions instead: the cache routes, which the folder checks leave out.
    """
    found = []
    for function in TREE.body:
        if not isinstance(function, ast.FunctionDef):
            continue
        if (function.name not in only) if only else (function.name in CACHE_ROUTES):
            continue
        local: Dict[str, List[str]] = {}
        for node in ast.walk(function):
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                named = repos_of(node.value, local, scope)
                if named:
                    local[node.targets[0].id] = named
        for call in ast.walk(function):
            if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute) and call.func.attr in LOADERS):
                continue
            source = next((k.value for k in call.keywords if k.arg == "config"), call.args[0] if call.args else None)
            if call.func.attr == "from_single_file":
                source = next((k.value for k in call.keywords if k.arg == "config"), None)
            if source is None:
                continue
            owner = ast.unparse(call.func.value)
            for repo in repos_of(source, local, scope):
                subfolders = subfolders_of(call, function)
                if subfolders:
                    # A config read, or a single component's weights.
                    found += [(call.lineno, repo, owner, sub,
                               "weights" if call.func.attr == "from_pretrained" and sub not in NOT_WEIGHTS else "config")
                              for sub in subfolders]
                    continue
                if owner in UNCHECKED_CLASSES:
                    continue
                assert owner in REQUIRED_COMPONENTS, f"line {call.lineno}: add {owner} to REQUIRED_COMPONENTS"
                given = {k.arg for k in call.keywords}
                for component in sorted(REQUIRED_COMPONENTS[owner] - given):
                    found.append((call.lineno, repo, owner, component, "config" if component in NOT_WEIGHTS else "weights"))
    return found


class PipelineComponentsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scope = module_scope()
        cls.loads = loads(cls.scope)

    def test_the_scan_finds_the_video_and_image_loads(self):
        lines = {(repo, owner) for _, repo, owner, _, _ in self.loads}
        for expected in [("Lightricks/LTX-2", "LTX2Pipeline"), ("Lightricks/LTX-2", "LTX2ImageToVideoPipeline"),
                         ("Wan-AI/Wan2.2-I2V-A14B-Diffusers", "WanImageToVideoPipeline"),
                         ("Tongyi-MAI/Z-Image-Turbo", "ZImagePipeline"),
                         ("stabilityai/stable-diffusion-xl-base-1.0", "StableDiffusionXLPipeline")]:
            self.assertIn(expected, lines)

    def test_every_component_read_is_downloaded(self):
        for line, repo, owner, component, _ in self.loads:
            allow = self.scope["allow_patterns_for_repo"](repo)
            with self.subTest(line=line, repo=repo, owner=owner, component=component):
                self.assertTrue(allow is None or any(p.startswith((f"{component}/", "**/")) for p in allow),
                                f"{repo} never downloads {component}/, which line {line} reads")

    def test_every_component_read_is_checked_before_it_is_read(self):
        for line, repo, owner, component, kind in self.loads:
            spec = self.scope["REPO_SPECS"].get(repo)
            with self.subTest(line=line, repo=repo, owner=owner, component=component):
                self.assertIsNotNone(spec, f"{repo} has no readiness spec")
                files = spec.get("must_files", [])
                if component in ("tokenizer", "tokenizer_2", "processor"):
                    held = component in spec.get("must_tokenizers", [])
                elif kind == "config":
                    held = (component in spec.get("extra_dirs", []) or component in spec.get("must_weight_dirs", [])
                            or any(f.startswith(f"{component}/") for f in files))
                else:
                    held = component in spec.get("must_weight_dirs", [])
                self.assertTrue(held, f"readiness for {repo} never checks the {kind} of {component}/, which line {line} reads")

    def listed(self, repo):
        allow = self.scope["allow_patterns_for_repo"](repo)
        return lambda name: any(fnmatch(name, pattern) for pattern in allow)

    def test_ltx2_downloads_its_text_encoder_and_not_the_weights_the_gguf_replaces(self):
        listed = self.listed("Lightricks/LTX-2")
        self.assertTrue(listed("text_encoder/model-00011-of-00011.safetensors"))
        self.assertTrue(listed("text_encoder/model.safetensors.index.json"))
        self.assertTrue(listed("transformer/config.json"))
        # The same text encoder weights a second time, the transformer the GGUF replaces, the root checkpoints.
        self.assertFalse(listed("text_encoder/diffusion_pytorch_model-00001-of-00012.safetensors"))
        self.assertFalse(listed("transformer/diffusion_pytorch_model-00001-of-00008.safetensors"))
        self.assertFalse(listed("ltx-2-19b-dev.safetensors"))

    def test_wan_downloads_its_encoders_and_not_the_experts_the_ggufs_replace(self):
        listed = self.listed("Wan-AI/Wan2.2-I2V-A14B-Diffusers")
        for name in ("text_encoder/model-00003-of-00003.safetensors", "tokenizer/tokenizer.json",
                     "vae/diffusion_pytorch_model.safetensors", "transformer/config.json", "transformer_2/config.json"):
            self.assertTrue(listed(name), name)
        for name in ("transformer/diffusion_pytorch_model-00001-of-00012.safetensors",
                     "transformer_2/diffusion_pytorch_model-00012-of-00012.safetensors", "assets/moe_arch.png"):
            self.assertFalse(listed(name), name)

    def test_every_repository_a_plan_fetches_lists_its_files_or_says_why_not(self):
        plan = next(n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name == "_plan_for")
        repos = set()
        for node in ast.walk(plan):
            if isinstance(node, ast.Dict):
                for key, value in zip(node.keys, node.values):
                    if isinstance(key, ast.Constant) and key.value == "repos_to_fetch" and isinstance(value, ast.List):
                        for item in value.elts:
                            if isinstance(item, ast.Subscript):  # one of a table of repositories
                                repos.update(self.scope[item.value.id].values())
                            else:
                                repos.add(self.scope[item.id])
        self.assertIn("Lightricks/LTX-2", repos)
        whole = self.scope["WHOLE_REPOS"]
        for repo in sorted(repos):
            with self.subTest(repo=repo):
                if self.scope["allow_patterns_for_repo"](repo) is None:
                    self.assertTrue(whole.get(repo, "").strip(),
                                    f"{repo} is downloaded whole: list its files, or give the reason in WHOLE_REPOS")
                else:
                    self.assertNotIn(repo, whole, f"{repo} lists its files, so it is not downloaded whole")

    def test_the_cache_route_checks_every_file_it_reads(self):
        # /video/test has no download of its own: a file its list leaves out passes the check and fails the run.
        held: Dict[str, set] = {}
        for repo, name in self.scope["WAN_TEST_FILES"]:
            held.setdefault(repo, set()).add(name)
        # The base repository's files from its tree listing; a config read elsewhere is its config.json.
        listing = {self.scope["WAN_REPO"]: [*self.scope["WAN_CONFIG_FILES"], *self.scope["WAN_PINNED_FILES"]]}
        reads = loads(self.scope, only=CACHE_ROUTES)
        self.assertGreaterEqual(len(reads), 6)
        for line, repo, owner, component, kind in reads:
            files = {name for name in listing.get(repo, [f"{component}/config.json"]) if name.startswith(f"{component}/")}
            with self.subTest(line=line, repo=repo, owner=owner, component=component):
                self.assertTrue(files)
                self.assertLessEqual(files, held.get(repo, set()),
                                     f"/video/test reads {component}/ of {repo} without checking {sorted(files - held.get(repo, set()))}")
        self.assertIn("model_index.json", held[self.scope["WAN_REPO"]])
        route = next(n for n in TREE.body if isinstance(n, ast.FunctionDef) and n.name in CACHE_ROUTES)
        downloads = [call for call in ast.walk(route) if isinstance(call, ast.Call)
                     and isinstance(call.func, ast.Name) and call.func.id == "hf_hub_download"]
        self.assertEqual(len(downloads), 2)
        for call in downloads:
            named = {k.arg: self.scope[k.value.id] for k in call.keywords if k.arg in ("repo_id", "filename")}
            with self.subTest(line=call.lineno):
                self.assertIn(named["filename"], held.get(named["repo_id"], set()))

    def test_the_component_table_matches_diffusers(self):
        try:
            import diffusers
        except ImportError:
            self.skipTest("diffusers is not installed here")
        for name, required in REQUIRED_COMPONENTS.items():
            cls = getattr(diffusers, name, None)
            if cls is None:
                continue
            expected, _ = cls._get_signature_keys(cls)
            with self.subTest(pipeline=name):
                self.assertEqual(set(expected) - set(cls._optional_components), required)


class PinnedReadiness:
    """Readiness reads the folder only: no request, and every pinned file at its full size."""
    REPO = PREFIX = ""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.models = Path(folder.name)
        self.scope = module_scope()
        names = ("repo_local_dir", "_repo_completeness", "_has_any_weights", "_tokenizer_ok", "_nonzero",
                 "_is_valid_safetensors", "_is_valid_gguf")
        body = [node for node in TREE.body if isinstance(node, ast.FunctionDef) and node.name in names]
        self.scope.update(MODEL_DIR=self.models, Path=Path, json=json, _safetensors_open=None,
                          DEFAULT_SPEC={"must_files": ["model_index.json"]})
        exec(compile(ast.Module(body=body, type_ignores=[]), "diffuser", "exec"), self.scope)
        self.root = self.scope["repo_local_dir"](self.REPO)
        self.pinned = self.scope[f"{self.PREFIX}_PINNED_FILES"]
        self.shards = [name for name in self.pinned if name.startswith("text_encoder/")]
        for name in self.scope[f"{self.PREFIX}_CONFIG_FILES"]:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            shards = {f"layer.{n}": Path(shard).name for n, shard in enumerate(self.shards)}
            path.write_text(json.dumps({"weight_map": shards}) if name.endswith(".index.json") else "{}")
        for name, (size, _) in self.pinned.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with open(path, "wb") as handle:
                handle.truncate(size)
            if getattr(os.stat(path), "st_blocks", 1 << 40) * 512 > (1 << 20):
                self.skipTest("this file system writes every byte of a sparse file")

    def readiness(self):
        return self.scope["_repo_completeness"](self.REPO)

    def test_a_complete_folder_is_ready_without_the_transformer_weights(self):
        report = self.readiness()
        self.assertEqual(report["missing"], [])
        self.assertTrue(report["ok"])
        self.assertEqual(report["bytes"], 0)

    def test_a_folder_without_its_text_encoder_is_not_ready(self):
        for shard in self.shards:
            (self.root / shard).unlink()
        report = self.readiness()
        self.assertFalse(report["ok"])
        self.assertIn("text_encoder/*(weights)", report["missing"])

    def test_a_shard_cut_short_is_not_ready(self):
        shard = self.root / self.shards[-1]
        with open(shard, "r+b") as handle:
            handle.truncate(shard.stat().st_size - 1)
        report = self.readiness()
        self.assertFalse(report["ok"])
        self.assertIn(f"{self.shards[-1]} (incomplete)", report["missing"])
        # The whole shard is downloaded again, so the screen counts all of it.
        self.assertEqual(report["bytes"], self.pinned[self.shards[-1]][0])

    def test_every_pinned_file_carries_its_sha256(self):
        for name, (size, sha256) in self.pinned.items():
            with self.subTest(name=name):
                self.assertGreater(size, 0)
                self.assertRegex(sha256, r"^[0-9a-f]{64}$")


class Ltx2ReadinessTest(PinnedReadiness, unittest.TestCase):
    REPO, PREFIX = "Lightricks/LTX-2", "LTX2"


class WanReadinessTest(PinnedReadiness, unittest.TestCase):
    REPO, PREFIX = "Wan-AI/Wan2.2-I2V-A14B-Diffusers", "WAN"


if __name__ == "__main__":
    unittest.main()
