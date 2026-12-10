"""A meditation's narration never fetches a file: Kokoro's weights, voices and English tagger come
through Download Required, and /audio/turbo refuses with model_missing until they are on this device."""
import hashlib
import importlib
import re
import socket
import sys
import tempfile
import types
import unittest
import zipfile
from pathlib import Path
from unittest import mock

SERVER = Path(__file__).parents[1] / 'src/server'
sys.path.insert(0, str(SERVER))
import kokoro_assets  # noqa: E402

DIFFUSER = (SERVER / 'diffuser.py').read_text()
VOICES = ['af_heart', 'am_adam']


def no_network(*_args, **_kwargs):
    raise AssertionError('a narration check must not open a connection')


class KokoroAssetsTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.models = Path(temp.name)
        self.repo = self.models / 'repos' / 'hexgrad__Kokoro-82M'
        self.cache = {}
        hub = types.SimpleNamespace(try_to_load_from_cache=lambda repo, filename: self.cache.get(filename))
        patches = [
            mock.patch.dict(sys.modules, {'huggingface_hub': hub}),
            mock.patch.object(socket.socket, 'connect', no_network),
            mock.patch.object(kokoro_assets, '_tagger_installed', self.tagger_installed),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.path_before = list(sys.path)
        self.addCleanup(self.restore_path)

    def restore_path(self):
        sys.path[:] = self.path_before
        importlib.invalidate_caches()

    def tagger_installed(self):
        # Installed means a dist-info the import system can see, as spaCy checks it.
        site = self.models / kokoro_assets.SPACY_SITE_DIR
        return str(site) in sys.path and any(site.glob('en_core_web_sm-*.dist-info/METADATA'))

    def write(self, root, name, data=b'x'):
        path = Path(root) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def write_repo(self):
        for name in kokoro_assets.repo_files(VOICES):
            self.write(self.repo, name)

    def write_wheel(self, data=None):
        wheel = self.models / kokoro_assets.SPACY_WHEEL_FILE
        wheel.parent.mkdir(parents=True, exist_ok=True)
        if data is None:
            with zipfile.ZipFile(wheel, 'w') as archive:
                archive.writestr('en_core_web_sm/__init__.py', '')
                archive.writestr('en_core_web_sm-3.8.0.dist-info/METADATA', 'Name: en_core_web_sm\nVersion: 3.8.0\n')
        else:
            wheel.write_bytes(data)
        # This fixture stands for the release: its digest is the one the wheel is checked against.
        self.pin(hashlib.sha256(wheel.read_bytes()).hexdigest())
        return wheel

    def pin(self, digest):
        patch = mock.patch.object(kokoro_assets, 'SPACY_WHEEL_SHA256', digest)
        patch.start()
        self.addCleanup(patch.stop)

    def test_nothing_on_the_device_is_refused_by_name_and_nothing_is_written(self):
        with self.assertRaises(kokoro_assets.KokoroModelMissing) as refused:
            kokoro_assets.assets_for(self.repo, self.models, 'af_heart', VOICES)
        self.assertEqual(refused.exception.code, 'model_missing')
        self.assertEqual(refused.exception.pipeline, 'audio_turbo')
        self.assertEqual(refused.exception.missing, [*kokoro_assets.repo_files(VOICES), kokoro_assets.SPACY_WHEEL_FILE])
        self.assertEqual(list(self.models.iterdir()), [])

    def test_one_voice_missing_is_enough_to_refuse(self):
        self.write_repo()
        self.write_wheel()
        (self.repo / 'voices/am_adam.pt').unlink()
        with self.assertRaises(kokoro_assets.KokoroModelMissing) as refused:
            kokoro_assets.assets_for(self.repo, self.models, 'af_heart', VOICES)
        self.assertEqual(refused.exception.missing, ['voices/am_adam.pt'])

    def test_downloaded_files_are_read_in_place_and_the_tagger_is_unpacked_without_pip(self):
        self.write_repo()
        self.write_wheel()
        assets = kokoro_assets.assets_for(self.repo, self.models, 'am_adam', VOICES)
        self.assertEqual(assets['config'], self.repo / 'config.json')
        self.assertEqual(assets['model'], self.repo / kokoro_assets.KOKORO_MODEL_FILE)
        # The voice is a file path: KPipeline loads a path and fetches only a bare name.
        self.assertEqual(assets['voice'], self.repo / 'voices/am_adam.pt')
        self.assertTrue(str(assets['voice']).endswith('.pt'))
        self.assertTrue((self.models / kokoro_assets.SPACY_SITE_DIR / 'en_core_web_sm/__init__.py').is_file())
        self.assertIn(str(self.models / kokoro_assets.SPACY_SITE_DIR), sys.path)

    def test_an_earlier_install_in_the_hugging_face_cache_stays_ready(self):
        cached = Path(tempfile.mkdtemp(dir=self.models))
        self.cache = {name: str(self.write(cached, name)) for name in kokoro_assets.repo_files(VOICES)}
        self.write_wheel()
        self.assertEqual(kokoro_assets.missing_repo_files(self.repo, VOICES), [])
        assets = kokoro_assets.assets_for(self.repo, self.models, 'af_heart', VOICES)
        self.assertEqual(assets['voice'], cached / 'voices/af_heart.pt')
        self.assertFalse(self.repo.exists())

    def test_a_wheel_that_is_not_the_release_is_missing_and_nothing_of_it_is_unpacked(self):
        # A partial or altered download is listed under Download Required again, never unpacked and imported.
        self.write_repo()
        self.write_wheel()
        self.pin('0' * 64)
        with self.assertRaises(kokoro_assets.KokoroModelMissing) as refused:
            kokoro_assets.assets_for(self.repo, self.models, 'af_heart', VOICES)
        self.assertEqual(refused.exception.missing, [kokoro_assets.SPACY_WHEEL_FILE])
        self.assertFalse((self.models / kokoro_assets.SPACY_SITE_DIR).exists())

    def test_a_wheel_that_is_not_an_archive_is_missing(self):
        self.write_repo()
        self.write_wheel(b'not a zip archive')
        with self.assertRaises(kokoro_assets.KokoroModelMissing) as refused:
            kokoro_assets.assets_for(self.repo, self.models, 'af_heart', VOICES)
        self.assertEqual(refused.exception.missing, [kokoro_assets.SPACY_WHEEL_FILE])
        self.assertFalse((self.models / kokoro_assets.SPACY_SITE_DIR).exists())

    def test_the_pinned_digest_is_the_release_wheel(self):
        self.assertRegex(kokoro_assets.SPACY_WHEEL_SHA256, r'^[0-9a-f]{64}$')
        self.assertEqual(kokoro_assets.SPACY_WHEEL_SHA256, '1932429db727d4bff3deed6b34cfc05df17794f4a52eeb26cf8928f7c1a0fb85')

    def test_an_empty_file_is_not_a_download(self):
        self.write_repo()
        self.write(self.repo, kokoro_assets.KOKORO_MODEL_FILE, b'')
        self.assertEqual(kokoro_assets.missing_repo_files(self.repo, VOICES), [kokoro_assets.KOKORO_MODEL_FILE])


class TurboRouteWiringTest(unittest.TestCase):
    """diffuser.py needs the ML stack to import: its wiring is read from the source."""

    def route(self):
        start = DIFFUSER.index('def audio_turbo_kokoro():')
        # The route ends at the next line that starts at the margin.
        return DIFFUSER[start:start + re.search(r'\n(?=\S)', DIFFUSER[start + 1:]).start() + 1]

    def test_the_plan_lists_the_repository_and_the_tagger_so_download_required_shows_them(self):
        plan = DIFFUSER[DIFFUSER.index('if pipeline in ("audio", "audio_turbo", "kokoro"):'):]
        plan = plan[:plan.index('\n    if pipeline in (', 10)]
        self.assertIn('"repos_to_fetch": [KOKORO_REPO]', plan)
        self.assertIn('_spacy_wheel_entry()', plan)
        # The downloader and the readiness check verify the wheel against the release digest.
        self.assertIn('return {**_sf(SPACY_WHEEL_FILE, SPACY_WHEEL_URL, SPACY_WHEEL_SIZE), "sha256": SPACY_WHEEL_SHA256, "strict": True}', DIFFUSER)
        self.assertNotIn('always report as ready', DIFFUSER)
        self.assertRegex(DIFFUSER, r'if repo_id == KOKORO_REPO:\n\s+# .*\n\s+return kokoro_repo_files\(KOKORO_VOICES\)')
        self.assertRegex(DIFFUSER, r'if repo_id == KOKORO_REPO:\n\s+# .*\n\s+missing = kokoro_missing_files\(root, KOKORO_VOICES\)')

    def test_the_route_refuses_before_any_generation_and_reads_the_voice_from_disk(self):
        route = self.route()
        check = route.index('kokoro_assets_for(repo_local_dir(KOKORO_REPO), MODEL_DIR, voice, KOKORO_VOICES)')
        self.assertLess(check, route.index('genbus.new('))
        self.assertRegex(route, r'except KokoroModelMissing as exc:\n\s+return jsonify\(\{"error": str\(exc\), "code": exc\.code, "pipeline": exc\.pipeline, "missing": exc\.missing\}\), 409')
        self.assertIn('_load_kokoro_pipeline(assets)', route)
        self.assertIn('pipeline(prompt, voice=str(assets["voice"]), speed=speed)', route)
        self.assertNotRegex(route, r'voice=voice\b')

    def test_the_loader_gives_kokoro_both_files_so_it_makes_no_request(self):
        loader = DIFFUSER[DIFFUSER.index('def _load_kokoro_pipeline(assets):'):]
        loader = loader[:loader.index('\n@app.route')]
        self.assertIn('KModel(repo_id=KOKORO_REPO, config=str(assets["config"]), model=str(assets["model"]))', loader)
        self.assertIn("KPipeline(lang_code='a', repo_id=KOKORO_REPO, model=model)", loader)

    def test_the_wheel_name_is_lowercase(self):
        self.assertEqual(kokoro_assets.SPACY_WHEEL_FILE, kokoro_assets.SPACY_WHEEL_FILE.lower())
        self.assertTrue(re.match(r'https://github\.com/explosion/spacy-models/releases/download/', kokoro_assets.SPACY_WHEEL_URL))


if __name__ == '__main__':
    unittest.main()
