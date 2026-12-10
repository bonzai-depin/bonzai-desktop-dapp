"""Every Hugging Face download is fetched at a commit, never at a branch.

A branch can serve other bytes than the sizes and SHA-256 pinned in diffuser.py, and the download then fails its
check or, without a digest, installs a different model (the Z-Image GGUF was replaced upstream after it was pinned;
MiniMax H3's 21 GB were fetched from main). The offline harnesses read diffuser.py's constants with literal_eval, so
a URL built with an f-string reaches them as a placeholder and was never checked. This test imports the real module,
in a child process on an empty model folder with the network refused, and reads the URLs it would download.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SERVER = Path(__file__).resolve().parent.parent / "src" / "server"
COMMIT = re.compile(r"^[0-9a-f]{40}$")
HUB_DOWNLOAD = re.compile(r"^https://huggingface\.co/([^/]+/[^/]+)/resolve/([^/]+)/")

# Run in the child: plans for every pipeline `_plan_for` names, the revision of every repository they fetch, and
# every Hub download URL the module holds as a constant, as `_pinned_hub_url` hands it to the downloader.
CHILD = r"""
import ast, json, sys
from unittest import mock
sys.path.insert(0, sys.argv[1])
import diffuser as d

def refuse(*args, **kwargs):
    raise AssertionError("a plan reached the network")

tree = ast.parse(open(d.__file__, encoding="utf-8").read())
plan_for = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "_plan_for")
names = sorted({v.value for node in ast.walk(plan_for)
                if isinstance(node, ast.Compare) and isinstance(node.left, ast.Name) and node.left.id == "pipeline"
                for right in node.comparators for v in (right.elts if isinstance(right, ast.Tuple) else [right])
                if isinstance(v, ast.Constant) and isinstance(v.value, str)})

def resolved(call, *args):
    try:
        return {"value": call(*args)}
    except Exception as error:
        return {"error": f"{type(error).__name__}: {error}"}

out = {"plans": {}, "constants": {}, "unlisted": resolved(d._hub_revision, "nobody/not-pinned"),
       "branch": resolved(d._pinned_hub_url, "https://huggingface.co/hexgrad/Kokoro-82M/resolve/v1/config.json"),
       "model_dir": str(d.MODEL_DIR)}
with mock.patch.object(d, "requests", side_effect=refuse), mock.patch.object(d, "HfApi", side_effect=refuse):
    for name in names:
        plan = d._plan_for(name)
        out["plans"][name] = {
            "repos": {repo: resolved(d._hub_revision, repo) for repo in plan.get("repos_to_fetch", [])},
            "urls": [entry.get("url") or "" for entry in plan.get("single_files", [])],
        }

def walk(value, path):
    if isinstance(value, str):
        if "huggingface.co/" in value and "/resolve/" in value:
            out["constants"][path] = resolved(d._pinned_hub_url, value)
    elif isinstance(value, dict):
        for key, item in value.items():
            walk(item, f"{path}[{key!r}]")
    elif isinstance(value, (list, tuple)):
        for index, item in enumerate(value):
            walk(item, f"{path}[{index}]")

for key, value in vars(d).items():
    if key.isupper():
        walk(value, key)
print("PINS " + json.dumps(out))
"""


class HubPinsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        env = {**os.environ, "BONZAI_MODEL_DIR": folder.name, "BONZAI_DISABLE_SHARD": "1", "HF_HUB_OFFLINE": "1",
               "HF_HOME": str(Path(folder.name) / "hf")}
        run = subprocess.run([sys.executable, "-c", CHILD, str(SERVER)], cwd=folder.name, env=env,
                             capture_output=True, text=True, timeout=600)
        line = next((l for l in run.stdout.splitlines() if l.startswith("PINS ")), None)
        if line is None:
            raise AssertionError(f"diffuser.py did not import:\n{run.stderr[-4000:]}")
        cls.pins = json.loads(line[5:])
        cls.folder = folder.name

    def test_the_module_ran_on_an_empty_model_folder(self):
        self.assertEqual(Path(self.pins["model_dir"]).resolve(), Path(self.folder).resolve())

    def test_every_repository_a_plan_fetches_has_a_pinned_commit(self):
        repos = {repo: revision for plan in self.pins["plans"].values() for repo, revision in plan["repos"].items()}
        self.assertGreaterEqual(len(repos), 10)
        for repo, revision in repos.items():
            with self.subTest(repo=repo):
                self.assertRegex(revision.get("value", revision.get("error")), COMMIT)

    def test_every_hub_file_a_plan_downloads_is_at_a_commit(self):
        urls = {url for plan in self.pins["plans"].values() for url in plan["urls"] if HUB_DOWNLOAD.match(url)}
        # MiniMax H3's two GGUFs (8.06 GB and 13.1 GB) were fetched from main: they are among what is checked.
        self.assertTrue(any("MiniMax-H3-GGUF" in url for url in urls))
        for url in urls:
            with self.subTest(url=url):
                self.assertRegex(HUB_DOWNLOAD.match(url).group(2), COMMIT)

    def test_every_hub_url_the_module_holds_resolves_to_a_commit(self):
        # Built with f-strings or not: each one, as the downloader would receive it.
        self.assertTrue(self.pins["constants"])
        for name, url in self.pins["constants"].items():
            with self.subTest(constant=name):
                self.assertIn("value", url, url.get("error"))
                self.assertRegex(HUB_DOWNLOAD.match(url["value"]).group(2), COMMIT)

    def test_a_repository_without_a_pinned_commit_is_never_fetched_at_a_branch(self):
        self.assertIn("KeyError", self.pins["unlisted"].get("error", ""))
        self.assertIn("ValueError", self.pins["branch"].get("error", ""))


if __name__ == "__main__":
    unittest.main()
