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
         '_write_verified_marker', '_verified_marker_path', '_verified_marker', '_url_revision', '_stream_download'}


def streamed(write):
    """_stream_download as it behaves: `write(part, update)` fills the .part, which `finish` checks (deleting it when it
    refuses the bytes) before it takes its final name. The real one is tested below with a server that answers here."""
    def run(url, dest, headers=None, update=None, is_cancelled=None, expected_size=0, finish=None):
        part = dest.with_suffix(dest.suffix + '.part')
        write(part, update or (lambda _count: None))
        if finish:
            try:
                finish(part)
            except Exception:
                part.unlink(missing_ok=True)
                raise
        part.replace(dest)
    return Mock(side_effect=run)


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

    def write_model(self, size=None, magic=b'GGUF', path=None):
        # Sparse file tests exact multi-GB accounting without downloading/allocating it.
        with (path or self.path).open('wb') as handle:
            handle.write(magic)
            handle.truncate(self.size if size is None else size)

    def download(self):
        self.env['_download_single_file'](self.pipeline, 'test', self.name, 'https://example.test/model')

    def test_completed_upstream_file_survives_final_validation_and_is_ready(self):
        def transfer(part, update):
            self.write_model(path=part)
            update(self.size)
        self.env['_stream_download'] = streamed(transfer)
        self.download()
        self.assertEqual(self.path.stat().st_size, self.size)
        self.assertTrue(self.env['_single_file_status']({'name': self.name})['ok'])
        self.download()
        self.env['_stream_download'].assert_called_once()  # retry reuses the complete file

    def test_truncated_file_is_not_accepted_as_complete(self):
        self.env['_stream_download'] = streamed(lambda part, _: self.write_model(1024, path=part))
        with self.assertRaisesRegex(ValueError, 'has size 1024'):
            self.download()
        self.assertFalse(self.path.exists())
        self.assertFalse(self.path.with_suffix('.gguf.part').exists(), 'refused bytes are not resumed')

    def test_matching_length_invalid_file_is_redownloaded(self):
        self.write_model(magic=b'HTML')
        self.env['_stream_download'] = streamed(lambda part, _: self.write_model(path=part))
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
        self.env['_stream_download'] = streamed(lambda part, _: part.write_bytes(correct))
        self.env['_download_single_file'](self.pipeline, 'runtime', name, 'https://example.test/runtime',
                                          size_hint=len(correct), sha256=digest)
        self.assertEqual(path.read_bytes(), correct)
        self.env['_stream_download'].assert_called_once()
        path.unlink()
        self.env['_stream_download'] = streamed(lambda part, _: part.write_bytes(b'X' * len(correct)))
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
        self.env['_stream_download'] = streamed(lambda part, _: part.write_bytes(model))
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
        self.env['_stream_download'] = streamed(lambda part, _: part.write_bytes(model))
        self.env['_download_single_file'](self.pipeline, 'pinned', name, f'https://huggingface.co/o/r/resolve/{commit}/F.gguf',
                                          size_hint=len(model), sha256=digest)
        marker = self.env['_verified_marker'](path, self.root)
        self.assertEqual((marker['sha256'], marker['revision'], marker['size']), (digest, commit, len(model)))
        # A file that fails its check is removed and leaves no marker.
        path.unlink()
        (self.root / '.verified').joinpath(name + '.json').unlink()
        self.env['_stream_download'] = streamed(lambda part, _: part.write_bytes(b'GGUF other bytes!'))
        with self.assertRaisesRegex(ValueError, 'integrity'):
            self.env['_download_single_file'](self.pipeline, 'pinned', name, 'https://example.test/pinned',
                                              size_hint=len(model), sha256=digest)
        self.assertFalse((self.root / '.verified' / (name + '.json')).exists())


class Response:
    """A server's answer, streamed in small chunks."""
    def __init__(self, status, body=b'', content_range=''):
        self.status_code, self.body = status, body
        self.headers = {'Content-Range': content_range} if content_range else {}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def raise_for_status(self):
        if self.status_code >= 400:
            raise IOError(f'HTTP {self.status_code}')

    def iter_content(self, chunk_size):
        for index in range(0, len(self.body), 4):
            yield self.body[index:index + 4]


class StreamDownloadTest(unittest.TestCase):
    """The download itself: what a .part may resume, and when the bytes take their final name."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.dest = Path(self.temp.name) / 'model.gguf'
        self.part = self.dest.with_suffix('.gguf.part')
        self.requests = Mock()
        self.env = dict(Path=Path, requests=self.requests, logger=logging.getLogger(__name__), time=__import__('time'),
                        shutil=__import__('shutil'), CancelledDownload=type('CancelledDownload', (Exception,), {}))
        node = next(node for node in TREE.body if isinstance(node, ast.FunctionDef) and node.name == '_stream_download')
        exec(compile(ast.Module(body=[node], type_ignores=[]), str(SOURCE), 'exec'), self.env)
        self.body = b'GGUF the whole file'

    def stream(self, *answers, **options):
        self.requests.get.side_effect = list(answers)
        self.env['_stream_download']('https://example.test/model', self.dest, {}, lambda _count: None, **options)
        return [call.kwargs['headers'].get('Range') for call in self.requests.get.call_args_list]

    def test_a_part_larger_than_its_file_is_fetched_again_from_its_first_byte(self):
        # Resuming it asks for bytes past the end: a 416 that would fail every retry.
        self.part.write_bytes(b'x' * (len(self.body) + 5))
        ranges = self.stream(Response(200, self.body), expected_size=len(self.body))
        self.assertEqual(ranges, [None])
        self.assertEqual(self.dest.read_bytes(), self.body)
        self.assertFalse(self.part.exists())

    def test_a_part_the_server_will_not_resume_is_fetched_again(self):
        # Of unknown size, the .part holds more than the file: the server says so with a 416, once.
        self.part.write_bytes(b'x' * (len(self.body) + 5))
        ranges = self.stream(Response(416, content_range=f'bytes */{len(self.body)}'), Response(200, self.body))
        self.assertEqual(ranges, [f'bytes={len(self.body) + 5}-', None])
        self.assertEqual(self.dest.read_bytes(), self.body)

    def test_a_part_holding_the_whole_file_is_finished_without_fetching_it_again(self):
        self.part.write_bytes(self.body)
        checked = []
        self.stream(Response(416, content_range=f'bytes */{len(self.body)}'), finish=lambda part: checked.append(part.read_bytes()))
        self.assertEqual(checked, [self.body])
        self.assertEqual(self.dest.read_bytes(), self.body)

    def test_a_whole_part_the_server_answers_416_without_a_length_is_finished(self):
        # Some servers answer a range past the end with a bare 416. A .part at the pinned size is the whole file:
        # it is checked and takes its name, never fetched again.
        self.part.write_bytes(self.body)
        checked = []
        ranges = self.stream(Response(416), expected_size=len(self.body), finish=lambda part: checked.append(part.read_bytes()))
        self.assertEqual(ranges, [f'bytes={len(self.body)}-'])
        self.assertEqual(checked, [self.body])
        self.assertEqual(self.dest.read_bytes(), self.body)
        # Short of the pinned size, the same answer means the server will not resume it: it is fetched again.
        self.dest.unlink()
        self.requests.reset_mock()
        self.part.write_bytes(self.body[:5])
        ranges = self.stream(Response(416), Response(200, self.body), expected_size=len(self.body))
        self.assertEqual(ranges, ['bytes=5-', None])
        self.assertEqual(self.dest.read_bytes(), self.body)

    def test_a_cancel_while_the_bytes_are_checked_stops_before_the_rename(self):
        # Checking gigabytes takes a while: a cancel meanwhile leaves the owner's copy as it was, and the checked
        # .part for a later download to finish.
        self.dest.write_bytes(b'GGUF the owners copy')
        cancelled = []
        with self.assertRaises(self.env['CancelledDownload']):
            self.stream(Response(200, self.body), is_cancelled=lambda: bool(cancelled), finish=lambda _part: cancelled.append(True))
        self.assertEqual(self.dest.read_bytes(), b'GGUF the owners copy')
        self.assertEqual(self.part.read_bytes(), self.body)

    def test_the_bytes_are_checked_before_they_take_their_final_name(self):
        # A crash while checking leaves a .part, never a file under its final name that nothing checked. Bytes the
        # check refuses are deleted, and the owner's copy at the final name stays as it was.
        self.dest.write_bytes(b'GGUF the owners copy')
        seen = []

        def refuse(part):
            seen.append((part.read_bytes(), self.dest.read_bytes()))
            raise ValueError('failed integrity verification')
        with self.assertRaisesRegex(ValueError, 'integrity'):
            self.stream(Response(200, self.body), finish=refuse)
        self.assertEqual(seen, [(self.body, b'GGUF the owners copy')])
        self.assertEqual(self.dest.read_bytes(), b'GGUF the owners copy')
        self.assertFalse(self.part.exists())


if __name__ == '__main__':
    unittest.main()
