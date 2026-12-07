import os
import sys
import unittest
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from action_detector import ActionDetector, classify_pose_from_coco


class TestActionDetector(unittest.TestCase):
    def test_standing_crouching_lying_classification(self):
        # Standing: tall upright keypoints
        stand_kps = np.zeros((17, 3), dtype=np.float32)
        stand_kps[5] = [100, 100, 0.9]
        stand_kps[6] = [140, 100, 0.9]
        stand_kps[11] = [105, 190, 0.9]
        stand_kps[12] = [135, 190, 0.9]
        stand_kps[13] = [105, 270, 0.9]
        stand_kps[14] = [135, 270, 0.9]
        stand_kps[15] = [105, 350, 0.9]
        stand_kps[16] = [135, 350, 0.9]
        self.assertEqual(classify_pose_from_coco(stand_kps, [80, 60, 160, 360])["pose"], "standing")

        # Crouching: bent knees
        crouch_kps = np.zeros((17, 3), dtype=np.float32)
        crouch_kps[5] = [100, 140, 0.9]
        crouch_kps[6] = [140, 140, 0.9]
        crouch_kps[11] = [105, 220, 0.9]
        crouch_kps[12] = [135, 220, 0.9]
        crouch_kps[13] = [150, 240, 0.9]
        crouch_kps[14] = [160, 240, 0.9]
        crouch_kps[15] = [110, 290, 0.9]
        crouch_kps[16] = [120, 290, 0.9]
        self.assertEqual(classify_pose_from_coco(crouch_kps, [80, 110, 180, 300])["pose"], "crouching")

        # Lying: horizontal bounding box & torso
        lying_kps = np.zeros((17, 3), dtype=np.float32)
        lying_kps[5] = [80, 280, 0.9]
        lying_kps[6] = [80, 310, 0.9]
        lying_kps[11] = [180, 285, 0.9]
        lying_kps[12] = [180, 315, 0.9]
        self.assertEqual(classify_pose_from_coco(lying_kps, [50, 260, 320, 340])["pose"], "lying")

    def test_fire_color_plus_flicker_distinguishes_static_vs_flickering_flame(self):
        detector = ActionDetector()

        # Frame 1: bright orange/yellow flame patch (BGR)
        f1 = np.zeros((240, 320, 3), dtype=np.uint8)
        f1[80:180, 100:200] = (15, 165, 255)
        res1 = detector.detect_fire_smoke(f1, camera_id="test_cam")
        self.assertFalse(res1["detected"])  # First frame has zero temporal flicker

        # Frame 2 identical static orange object -> still NO fire alert
        res2 = detector.detect_fire_smoke(f1.copy(), camera_id="test_cam")
        self.assertFalse(res2["detected"])

        # Frame 3 with flickering flame intensity/shape -> fire detected!
        f3 = np.zeros((240, 320, 3), dtype=np.uint8)
        f3[65:185, 95:215] = (40, 220, 255)
        f3[90:150, 120:180] = (10, 110, 255)
        res3 = detector.detect_fire_smoke(f3, camera_id="test_cam")
        self.assertTrue(res3["detected"])
        self.assertEqual(res3["type"], "fire")
        self.assertGreater(res3["flicker"], 0.16)


if __name__ == "__main__":
    unittest.main()
