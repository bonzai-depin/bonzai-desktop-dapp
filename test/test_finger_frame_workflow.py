import os
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock


SERVER_DIR = Path(__file__).resolve().parents[1] / "src" / "server"
sys.path.insert(0, str(SERVER_DIR))

import finger_frame_workflow as workflow  # noqa: E402
from finger_frame_workflow import FingerFrameTracker, order_quad  # noqa: E402


def hand(width, height, wrist, index, thumb):
    points = [SimpleNamespace(x=wrist[0] / width, y=wrist[1] / height) for _ in range(21)]
    points[0] = SimpleNamespace(x=wrist[0] / width, y=wrist[1] / height)
    points[4] = SimpleNamespace(x=thumb[0] / width, y=thumb[1] / height)
    points[8] = SimpleNamespace(x=index[0] / width, y=index[1] / height)
    points[9] = SimpleNamespace(x=wrist[0] / width, y=(wrist[1] - 60) / height)
    return points


class FingerFrameTrackerTest(unittest.TestCase):
    def test_orders_an_unordered_rectangle(self):
        self.assertEqual(
            order_quad([(700, 500), (100, 100), (100, 500), (700, 100)]),
            [(100.0, 100.0), (700.0, 100.0), (700.0, 500.0), (100.0, 500.0)],
        )

    def test_requires_two_open_hands(self):
        tracker = FingerFrameTracker(800, 600)
        left = hand(800, 600, (180, 400), (120, 110), (130, 500))
        right = hand(800, 600, (620, 400), (680, 110), (670, 500))
        result = tracker.update([right, left])
        self.assertIsNotNone(result.quad)
        self.assertEqual(result.quad[0], (120.0, 110.0))

    def test_rejects_closed_fingers_and_holds_short_dropouts(self):
        tracker = FingerFrameTracker(800, 600)
        left = hand(800, 600, (180, 400), (120, 110), (130, 500))
        right = hand(800, 600, (620, 400), (680, 110), (670, 500))
        tracker.update([left, right])
        self.assertIsNotNone(tracker.update([]).quad)

        closed = hand(800, 600, (180, 400), (120, 110), (125, 115))
        self.assertIsNotNone(tracker.update([closed, right]).quad)
        for _ in range(13):
            result = tracker.update([])
        self.assertIsNone(result.quad)


class HandModelRefusalTest(unittest.TestCase):
    """A run reaches the network only when the person asks: without the hand model it refuses, it never fetches."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for patcher in (
            mock.patch.dict(os.environ, {"BONZAI_MODEL_DIR": self.temp.name}),
            # Any connection, by any library, fails the test.
            mock.patch.object(socket.socket, "connect", side_effect=AssertionError("a run opened a connection")),
            # The model is checked before a clip is read, so a refusal costs nothing.
            mock.patch.object(workflow.cv2, "VideoCapture", side_effect=AssertionError("the clip was read first")),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def models(self):
        return sorted((str(path.relative_to(self.root)), path.stat().st_size) for path in self.root.rglob("*") if path.is_file())

    def assertRefused(self, run):
        before = self.models()
        with self.assertRaises(workflow.HandModelMissing) as caught:
            run()
        # The code and the requirement let the screen name the download in the reader's language.
        self.assertEqual(caught.exception.code, "model_missing")
        self.assertEqual(caught.exception.pipeline, "hand_tracking")
        self.assertEqual(self.models(), before, "the run wrote to the model directory")

    def test_analysis_without_the_model_refuses_instead_of_downloading(self):
        self.assertRefused(lambda: workflow.analyze_video(str(self.root / "gesture.mp4")))

    def test_composite_without_the_model_refuses_instead_of_downloading(self):
        self.assertRefused(lambda: workflow.composite_video(
            str(self.root / "gesture.mp4"), str(self.root / "scene.mp4"), str(self.root / "out.mp4"), "ffmpeg"))

    def test_an_interrupted_copy_is_not_taken_for_the_model(self):
        path = self.root / workflow.HAND_LANDMARKER_FILE
        path.parent.mkdir(parents=True)
        path.write_bytes(b"\0" * 1024)
        self.assertRefused(lambda: workflow.analyze_video(str(self.root / "gesture.mp4")))

    def test_the_downloaded_model_is_read_where_the_plan_puts_it(self):
        path = self.root / workflow.HAND_LANDMARKER_FILE
        path.parent.mkdir(parents=True)
        with path.open("wb") as handle:
            handle.truncate(workflow.HAND_LANDMARKER_MIN_BYTES)
        self.assertEqual(workflow._hand_model_path(), str(path))


if __name__ == "__main__":
    unittest.main()
