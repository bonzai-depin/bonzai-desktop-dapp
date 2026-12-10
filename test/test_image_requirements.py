"""Validate real image readiness helpers without loading the ML runtime."""
import ast
import json
import tempfile
import unittest
from pathlib import Path
from typing import Dict, Any, Optional, Tuple, List

SOURCE = Path(__file__).parents[1] / 'src/server/diffuser.py'
TREE = ast.parse(SOURCE.read_text())


class ImageRequirementsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.env = dict(Path=Path, Dict=Dict, Any=Any, Optional=Optional, Tuple=Tuple, List=List, json=json,
                        _safetensors_open=None, repo_local_dir=lambda _: self.root)
        names = {'_nonzero', '_is_valid_safetensors', '_is_valid_gguf', '_weights_header_ok',
                 '_tokenizer_ok', '_has_any_weights', '_repo_completeness', '_pinned_repo_file_state', '_verified_marker', '_listed_bytes',
                 '_repo_pinned_files', '_named',
                 '_verified_marker_path', '_pinned_bytes_damaged'}
        nodes = [n for n in TREE.body if
                 isinstance(n, ast.FunctionDef) and n.name in names or
                 isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id in {'REPO_SPECS', 'DEFAULT_SPEC', 'PINNED_REPO_FILES'} for t in n.targets)]
        # The module's literal constants, which the repository specifications are written with.
        for n in TREE.body:
            if isinstance(n, ast.Assign) and len(n.targets) == 1 and isinstance(n.targets[0], ast.Name):
                try:
                    self.env[n.targets[0].id] = ast.literal_eval(n.value)
                except ValueError:
                    pass
        self.env['KOKORO_REPO'] = 'hexgrad/Kokoro-82M'  # imported from kokoro_assets
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), 'exec'), self.env)

    def write(self, name, data='{}'):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(data)

    def sized(self, name, size):
        """A file of its pinned size, which takes no room: readiness reads its size, not its bytes."""
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, 'wb') as handle:
            handle.truncate(size)

    def test_every_image_component_is_required(self):
        for repo in ['black-forest-labs/FLUX.2-klein-4b', 'Tongyi-MAI/Z-Image-Turbo']:
            spec = self.env['REPO_SPECS'][repo]
            pinned = spec.get('file_sizes', {})
            for name in spec['must_files']:
                # An index names the shards pinned beside it.
                shards = {n.split('/', 1)[1]: n.split('/', 1)[1] for n in pinned if n.startswith(name.split('/')[0] + '/')}
                self.write(name, json.dumps({'weight_map': shards}) if name.endswith('.index.json') else '{}')
            self.write('tokenizer/tokenizer.json')
            for name, size in pinned.items():
                self.sized(name, size)
            for component in spec['must_weight_dirs']:
                if not any(n.startswith(component + '/') for n in pinned):
                    self.write(component + '/model.safetensors', 'weights')
            self.assertTrue(self.env['_repo_completeness'](repo)['ok'], repo)
            for component in spec['must_weight_dirs']:
                weights = [p for p in (self.root / component).iterdir() if p.suffix == '.safetensors']
                saved = {p: p.stat().st_size for p in weights}
                for path in weights:
                    path.unlink()
                self.assertFalse(self.env['_repo_completeness'](repo)['ok'], component)
                for path, size in saved.items():
                    self.sized(str(path.relative_to(self.root)), size)
            self.assertTrue(self.env['_repo_completeness'](repo)['ok'], repo)

    def test_missing_shard_never_passes_readiness(self):
        self.write('text_encoder/model.safetensors.index.json', json.dumps({'weight_map': {'a': 'one.safetensors', 'b': 'two.safetensors'}}))
        self.write('text_encoder/one.safetensors', 'weights')
        check = lambda: self.env['_has_any_weights'](self.root / 'text_encoder')
        self.assertFalse(check())
        self.write('text_encoder/two.safetensors', 'weights')
        self.assertTrue(check())
        self.write('text_encoder/two.safetensors', '')
        self.assertFalse(check())


if __name__ == '__main__':
    unittest.main()
