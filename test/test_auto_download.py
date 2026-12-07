"""Only a JSON `true` starts a download, on every route.

A generation whose model is missing refuses and lists the files under Download Required. A request
starts the download only when it says so plainly: "true", 1, "false" or a missing flag never start
tens of gigabytes nobody chose. Every route reads the flag through one helper, so no route can
coerce it differently again.
"""
import ast
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "server"))
TREE = ast.parse((ROOT / "src" / "server" / "diffuser.py").read_text(encoding="utf-8"))
FUNCTIONS = {node.name: node for node in TREE.body if isinstance(node, ast.FunctionDef)}


def helper():
    scope = {}
    exec(compile(ast.Module(body=[FUNCTIONS["_auto_download"]], type_ignores=[]), "diffuser", "exec"), scope)
    return scope["_auto_download"]


class AutoDownloadTest(unittest.TestCase):
    def test_only_a_json_true_asks_for_a_download(self):
        asked = helper()
        self.assertTrue(asked({"auto_download": True}))
        for data in ({}, {"auto_download": False}, {"auto_download": "true"}, {"auto_download": "false"},
                     {"auto_download": 1}, {"auto_download": "1"}, {"auto_download": None}, None, [], "auto_download"):
            with self.subTest(data=data):
                self.assertIs(asked(data), False)

    def test_every_route_reads_the_flag_through_the_helper(self):
        guarded = []
        for function in FUNCTIONS.values():
            if function.name == "_auto_download":
                continue
            flags = {}
            for node in ast.walk(function):
                if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                    flags[node.targets[0].id] = node.value
            for node in ast.walk(function):
                if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                        and node.func.id in ("_ensure_files_present_or_start", "_start_prefetch_pipeline")):
                    continue
                flag = next((k.value for k in node.keywords if k.arg == "auto_download"), None)
                if node.func.id == "_start_prefetch_pipeline" or flag is None:
                    continue
                guarded.append(function.name)
                if isinstance(flag, ast.Name):
                    flag = flags.get(flag.id, flag)
                with self.subTest(route=function.name, line=node.lineno):
                    # /video/enhance parses its options first and refuses a flag that is not a boolean.
                    self.assertIn(ast.unparse(flag), ("_auto_download(data)", "options.auto_download", "auto_download"),
                                  f"{function.name} decides on the download without the helper")
        for route in ("ltx2_gguf_video", "wan_i2v_video", "forecast_timeseries", "_run_shared_vision"):
            self.assertIn(route, guarded)
        self.assertGreaterEqual(len(set(guarded)), 12)

    def test_no_route_reads_the_flag_itself(self):
        for function in FUNCTIONS.values():
            if function.name == "_auto_download":
                continue
            for node in ast.walk(function):
                reads = (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "get"
                         and node.args and isinstance(node.args[0], ast.Constant) and node.args[0].value == "auto_download")
                with self.subTest(route=function.name, line=getattr(node, "lineno", 0)):
                    self.assertFalse(reads, f"{function.name} reads auto_download without the helper")

    def test_the_video_enhance_options_refuse_a_flag_that_is_not_a_boolean(self):
        from video_enhance import EnhanceOptions
        for value in ("true", 1, "false"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                EnhanceOptions.parse({"auto_download": value})


if __name__ == "__main__":
    unittest.main()
