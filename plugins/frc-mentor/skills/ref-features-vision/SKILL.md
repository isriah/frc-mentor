---
name: ref-features-vision
description: "Team reference: full feature-catalog entries for vision and field position (vision pose estimation), with prerequisites, a pseudocode approach, pitfalls, and checked reading links. Load it after `ref-feature-catalog` points you here."
user-invocable: false
---

# Feature catalog: vision and field position

Full entries for the ideas listed in `ref-feature-catalog`. Teach with **Approach** (pseudocode only) and **Read**.

### FC-10: Vision pose estimation

- **What:** Fuse AprilTag position measurements with wheel odometry using a pose estimator, weighting each measurement by how much to trust it.
- **Why it matters:** Accurate field position enables auto-alignment to scoring locations and more reliable autonomous routines.
- **Signs you need it:** Odometry drifting during auto; drivers lining up by eye; a camera on the robot that's only used for streaming video.
- **Prerequisites:** Reliable odometry first; a calibrated camera with a known mounting position; vision software (PhotonVision or Limelight).
- **Difficulty:** Advanced
- **Read:**
  - AprilTags: https://docs.wpilib.org/en/stable/docs/software/vision-processing/apriltag/apriltag-intro.html
  - Pose estimators: https://docs.wpilib.org/en/stable/docs/software/advanced-controls/state-space/state-space-pose-estimators.html
  - PhotonVision: https://docs.photonvision.org/
  - Limelight: https://docs.limelightvision.io/
- **Seen in:** _Not yet harvested._
