"""Kokoro narration files: which ones a run needs, where they are, and nothing fetched while it runs.

KPipeline fetches its weights and voices from Hugging Face on first use, and misaki
installs the spaCy English tagger with pip when it is absent. A run must never do
either: the files come through Download Required, and the route refuses until they
are on this device.
"""
import hashlib
import importlib
import os
import sys
import zipfile
from pathlib import Path
from typing import Dict, Iterable, List, Optional

KOKORO_REPO = "hexgrad/Kokoro-82M"
KOKORO_MODEL_FILE = "kokoro-v1_0.pth"
# misaki's English phonemizer loads this tagger by package name.
SPACY_MODEL = "en_core_web_sm"
SPACY_WHEEL_FILE = "speech/en_core_web_sm-3.8.0-py3-none-any.whl"
SPACY_WHEEL_URL = ("https://github.com/explosion/spacy-models/releases/download/"
                   "en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl")
# The release wheel's digest, as pip recorded it when it installed this tagger from SPACY_WHEEL_URL.
SPACY_WHEEL_SHA256 = "1932429db727d4bff3deed6b34cfc05df17794f4a52eeb26cf8928f7c1a0fb85"
# Its size, the Content-Length of a HEAD of SPACY_WHEEL_URL on 2026-12-07.
SPACY_WHEEL_SIZE = 12_806_118
SPACY_SITE_DIR = "speech/site-packages"


class KokoroModelMissing(RuntimeError):
    """The narration files are not all on this device; nothing was fetched."""
    code = "model_missing"
    pipeline = "audio_turbo"

    def __init__(self, missing: Iterable[str]):
        self.missing = list(missing)
        super().__init__("Kokoro narration files are not on this device: " + ", ".join(self.missing))


def repo_files(voices: Iterable[str]) -> List[str]:
    """The repository files a run reads: the weights, their config and every voice the route offers."""
    return ["config.json", KOKORO_MODEL_FILE, *[f"voices/{voice}.pt" for voice in voices]]


def _nonempty(path) -> bool:
    try:
        return os.path.isfile(path) and os.path.getsize(path) > 0
    except OSError:
        return False


def find_file(repo_dir: Path, name: str) -> Optional[Path]:
    """The downloaded copy, else one an earlier install left in the Hugging Face cache. Never a request."""
    local = Path(repo_dir) / name
    if _nonempty(local):
        return local
    try:
        from huggingface_hub import try_to_load_from_cache
        cached = try_to_load_from_cache(KOKORO_REPO, filename=name)
    except Exception:
        cached = None
    return Path(cached) if isinstance(cached, (str, os.PathLike)) and _nonempty(cached) else None


def missing_repo_files(repo_dir: Path, voices: Iterable[str]) -> List[str]:
    return [name for name in repo_files(voices) if find_file(repo_dir, name) is None]


def _tagger_installed() -> bool:
    try:
        from importlib.metadata import distribution
        distribution(SPACY_MODEL)
        return True
    except Exception:
        return False


def spacy_model_installed(model_dir: Path) -> bool:
    """The tagger is installed, or already unpacked from the downloaded wheel beside the models."""
    site = str(Path(model_dir) / SPACY_SITE_DIR)
    if os.path.isdir(site) and site not in sys.path:
        sys.path.append(site)
        importlib.invalidate_caches()
    return _tagger_installed()


def _wheel_digest_matches(wheel: Path) -> bool:
    digest = hashlib.sha256()
    with open(wheel, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest() == SPACY_WHEEL_SHA256


def ensure_spacy_model(model_dir: Path) -> bool:
    """Unpack the downloaded wheel beside the models when the tagger is not installed. No network.

    A wheel that is not the release (a partial or altered download) or not a readable archive counts as
    missing: it is listed under Download Required again and nothing of it is unpacked.
    """
    if spacy_model_installed(model_dir):
        return True
    wheel = Path(model_dir) / SPACY_WHEEL_FILE
    if not _nonempty(wheel) or not _wheel_digest_matches(wheel):
        return False
    try:
        with zipfile.ZipFile(wheel) as archive:
            if archive.testzip() is not None:
                return False
            site = Path(model_dir) / SPACY_SITE_DIR
            site.mkdir(parents=True, exist_ok=True)
            archive.extractall(site)
    except zipfile.BadZipFile:
        return False
    return spacy_model_installed(model_dir)


def assets_for(repo_dir: Path, model_dir: Path, voice: str, voices: Iterable[str]) -> Dict[str, Path]:
    """Every file one narration reads, or KokoroModelMissing naming what is absent."""
    missing = missing_repo_files(repo_dir, voices)
    if not ensure_spacy_model(model_dir):
        missing.append(SPACY_WHEEL_FILE)
    if missing:
        raise KokoroModelMissing(missing)
    return {
        "config": find_file(repo_dir, "config.json"),
        "model": find_file(repo_dir, KOKORO_MODEL_FILE),
        "voice": find_file(repo_dir, f"voices/{voice}.pt"),
    }
