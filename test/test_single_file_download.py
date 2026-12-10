"""Exercise production download helpers without importing the ML server stack."""
import ast
import json
import logging
import hashlib
import re
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import Optional, Dict, Any
from unittest.mock import Mock

SOURCE = Path(__file__).parents[1] / 'src/server/diffuser.py'
sys.path.insert(0, str(SOURCE.parent))
TREE = ast.parse(SOURCE.read_text())
NAMES = {'_expected_size', '_download_single_file', '_single_file_status', '_is_valid_gguf',
         '_write_verified_marker', '_verified_marker_path', '_verified_marker', '_url_revision'}


class SingleFileDownloadTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.env = dict(Path=Path, Optional=Optional, Dict=Dict, Any=Any,
                        PipelineDownload=object, MODEL_DIR=self.root,
                        normalize_model_filename=str.lower,
                        _gguf_lock=lambda _: threading.Lock(), _hf_token=lambda: None,
                        download_manager=Mock(), requests=Mock(), logger=logging.getLogger(__name__), json=json, re=re)
        nodes = [node for node in TREE.body if
                 isinstance(node, ast.FunctionDef) and node.name in NAMES or
                 isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id in ('EXPECTED_SIZES', 'VERIFIED_DIR', 'PREVIOUS_SIZES') for t in node.targets)]
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(SOURCE), 'exec'), self.env)
        self.name = 'z-image-turbo-q4_k_m.gguf'
        self.path = self.root / self.name
        self.size = self.env['EXPECTED_SIZES'][self.name]  # its size at the pinned commit
        self.pipeline = SimpleNamespace(cancelled=False)

    def write_model(self, size=None, magic=b'GGUF'):
        # Sparse file tests exact multi-GB accounting without downloading/allocating it.
        with self.path.open('wb') as handle:
            handle.write(magic)
            handle.truncate(self.size if size is None else size)

    def download(self):
        self.env['_download_single_file'](self.pipeline, 'test', self.name, 'https://example.test/model')

    def test_completed_upstream_file_survives_final_validation_and_is_ready(self):
        def transfer(url, dest, headers, update, is_cancelled):
            self.write_model()
            update(self.size)
        self.env['_stream_download'] = Mock(side_effect=transfer)
        self.download()
        self.assertEqual(self.path.stat().st_size, self.size)
        self.assertTrue(self.env['_single_file_status']({'name': self.name})['ok'])
        self.download()
        self.env['_stream_download'].assert_called_once()  # retry reuses the complete file

    def test_truncated_file_is_not_accepted_as_complete(self):
        self.env['_stream_download'] = Mock(side_effect=lambda *a, **k: self.write_model(1024))
        with self.assertRaisesRegex(ValueError, 'has size 1024'):
            self.download()
        self.assertFalse(self.path.exists())

    def test_matching_length_invalid_file_is_redownloaded(self):
        self.write_model(magic=b'HTML')
        self.env['_stream_download'] = Mock(side_effect=lambda *a, **k: self.write_model())
        self.download()
        self.env['_stream_download'].assert_called_once()
        self.assertTrue(self.env['_is_valid_gguf'](self.path))

    def test_an_unpinned_size_is_unknown_and_never_asked_of_the_network(self):
        # Readiness reads sizes from this repository only; an unknown size is 0, checked by SHA-256 if pinned.
        self.assertEqual(self.env['_expected_size']('missing.gguf', 'https://example.test/missing'), 0)
        self.assertEqual(self.env['_expected_size'](self.name, 'https://example.test/z'), self.size)
        self.assertEqual(self.env['requests'].mock_calls, [])
        self.assertNotIn('missing.gguf', self.env['EXPECTED_SIZES'])

    def test_pinned_runtime_redownloads_same_size_corruption_and_checks_new_bytes(self):
        name = 'seedvr2-fixture.zip'
        path = self.root / name
        correct = b'reviewed runtime'
        digest = hashlib.sha256(correct).hexdigest()
        path.write_bytes(b'X' * len(correct))
        self.env['_stream_download'] = Mock(side_effect=lambda *a, **k: path.write_bytes(correct))
        self.env['_download_single_file'](self.pipeline, 'runtime', name, 'https://example.test/runtime',
                                          size_hint=len(correct), sha256=digest)
        self.assertEqual(path.read_bytes(), correct)
        self.env['_stream_download'].assert_called_once()
        path.unlink()
        self.env['_stream_download'] = Mock(side_effect=lambda *a, **k: path.write_bytes(b'X' * len(correct)))
        with self.assertRaisesRegex(ValueError, 'integrity'):
            self.env['_download_single_file'](self.pipeline, 'runtime', name, 'https://example.test/runtime',
                                              size_hint=len(correct), sha256=digest)
        self.assertFalse(path.exists())

    def test_hand_tracking_plan_fetches_the_file_finger_frame_reads_into_its_folder(self):
        # Finger Frame refuses without its hand model; Download Required fetches it through this plan, to the path the run reads.
        from finger_frame_workflow import HAND_LANDMARKER_FILE, HAND_LANDMARKER_URL
        env = dict(self.env, HAND_LANDMARKER_FILE=HAND_LANDMARKER_FILE, HAND_LANDMARKER_URL=HAND_LANDMARKER_URL,
                   _sf=lambda name, url: {'name': name, 'url': url})
        plan_for = next(node for node in TREE.body if isinstance(node, ast.FunctionDef) and node.name == '_plan_for')
        exec(compile(ast.Module(body=[plan_for], type_ignores=[]), str(SOURCE), 'exec'), env)
        self.assertEqual(env['_plan_for']('hand_tracking'), {
            'repos_to_fetch': [], 'single_files': [{'name': HAND_LANDMARKER_FILE, 'url': HAND_LANDMARKER_URL}]})
        self.assertEqual(HAND_LANDMARKER_FILE, HAND_LANDMARKER_FILE.lower())
        # The file sits in a folder of the model directory: the download creates it.
        model = b'hand landmarker fixture'
        self.env['_stream_download'] = Mock(side_effect=lambda url, dest, **_: dest.write_bytes(model))
        self.env['_download_single_file'](self.pipeline, 'hand', HAND_LANDMARKER_FILE, HAND_LANDMARKER_URL,
                                          size_hint=len(model))
        self.assertEqual((self.root / HAND_LANDMARKER_FILE).read_bytes(), model)
        status = self.env['_single_file_status']({'name': HAND_LANDMARKER_FILE, 'size': len(model)})
        self.assertTrue(status['ok'])
        self.assertEqual(status['path'], str(self.root / HAND_LANDMARKER_FILE))

    def test_a_verified_download_leaves_a_marker_with_its_digest_and_commit(self):
        # Readiness reads the marker instead of hashing the file again; the commit says which upload it is.
        name = 'pinned-fixture.gguf'
        path = self.root / name
        model = b'GGUF pinned bytes'
        digest = hashlib.sha256(model).hexdigest()
        commit = 'b' * 40
        self.env['_stream_download'] = Mock(side_effect=lambda url, dest, **_: dest.write_bytes(model))
        self.env['_download_single_file'](self.pipeline, 'pinned', name, f'https://huggingface.co/o/r/resolve/{commit}/F.gguf',
                                          size_hint=len(model), sha256=digest)
        marker = self.env['_verified_marker'](path, self.root)
        self.assertEqual((marker['sha256'], marker['revision'], marker['size']), (digest, commit, len(model)))
        # A file that fails its check is removed and leaves no marker.
        path.unlink()
        (self.root / '.verified').joinpath(name + '.json').unlink()
        self.env['_stream_download'] = Mock(side_effect=lambda url, dest, **_: dest.write_bytes(b'GGUF other bytes!'))
        with self.assertRaisesRegex(ValueError, 'integrity'):
            self.env['_download_single_file'](self.pipeline, 'pinned', name, 'https://example.test/pinned',
                                              size_hint=len(model), sha256=digest)
        self.assertFalse((self.root / '.verified' / (name + '.json')).exists())


if __name__ == '__main__':
    unittest.main()
