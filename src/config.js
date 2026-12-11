// Everything you might want to tweak lives here.
export const CONFIG = {
  // The pendant: AprilTag 16h5, ID 1 (detected from your photo).
  dictionary: 'APRILTAG_16h5',
  markerId: 1,

  // Splat made from "The day/000021.JPG" with Apple SHARP, see tools/ply2spz.py
  splatUrl: './us.spz',
  // Point in the splat (SHARP/OpenCV coords, metres) that sits on the pendant.
  splatPivot: [0, -0.18, 2.1],

  // Size/placement of the scene, in "marker widths" (black square = 1).
  sceneWidth: 5,      // how wide the dinner scene appears
  sceneOffset: [0, 0.2, 0.6], // x right, y up, z toward the camera

  // Text shown under the scene. Write your own!
  title: 'that night ✦',
  message: 'Bu akşamı hatırlıyor musun?',

  // Start with the selfie camera (she wears it and looks at herself).
  facingMode: 'user',
};
