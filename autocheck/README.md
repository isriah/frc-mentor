# Auto check

Checks a robot project's PathPlanner autos against the field, the way a careful reviewer would. It finds:

- the robot's outline (bumpers included) hitting or brushing a field element or wall, with which corner or side and how far in
- corners swinging into something while the robot turns
- a starting pose that overlaps a field element
- one path ending where the next doesn't start, in position or heading, so the robot jerks or snaps around
- turns too sharp for the robot's turn rate limit at the speed the path allows, so it has to slow down or won't finish turning
- driving over bumps and under trenches (information; with the robot's height, it checks that it fits)

It also writes an animated top-down viewer: the robot's outline moving along each auto, turning amber or red during a finding, with the findings on the timeline.

Everything runs locally. No network, no API, no account. It's geometry, not physics: it assumes the robot follows the path exactly, with timing close to PathPlannerLib's. It doesn't model wheel slip, path-following error or mechanisms (named commands show as markers and take no time).

## Run it

From this folder, once: `npm install`. Then:

```bash
npm run check -- "C:\path\to\robot-project" --html autos.html
```

Options: `--auto NAME` (repeat to check several), `--html FILE`, `--json`, `--no-info`. The exit code is 1 when any auto has an error, so it can gate a pull request.

## Setup in a robot project

Nothing is required. It reads PathPlanner's folder (`src/main/deploy/pathplanner`): the autos, the paths, and `settings.json` for the robot's size with bumpers and its speed and turn limits. It picks the bundled field for the project's WPILib season.

An optional `autocheck.json` at the project root adds what PathPlanner doesn't know:

```json
{
  "field": "2026-rebuilt",
  "robot": { "sides": { "front": "intake", "back": "shooter" }, "height": 0.55 },
  "clearance": 0.05,
  "gapTolerance": 0.05,
  "headingTolerance": 5,
  "turningThreshold": 30,
  "rules": { "crossing": false }
}
```

- `field`: a bundled field (see `fields/`), a path to a field file, or `navgrid` to use PathPlanner's navgrid (center-only, 30 cm blocks).
- `robot.sides`: names used in messages, like "intake (front) side".
- `robot.height`: checks overhead elements like trenches, when the field file gives their `clearance`.
- `rules`: turn off any of `start-pose`, `contact`, `turn-swing`, `continuity`, `turn-rate`, `crossing`, `center-keepout`.

## Field files

A field is a JSON file per season in `fields/`, so nothing about one game is in the code. Each element is a rectangle (`rect: [x0, y0, x1, y1]`) or convex polygon in WPILib field coordinates (meters, origin at the blue alliance wall's right corner), with a kind:

- `solid`: must not be touched (hubs, towers)
- `drivable`: driven over (bumps); reported as information
- `overhead`: driven under if the robot fits (trenches); give `clearance`
- `keepout`: off limits by the rules

`"mirror": true` adds the other alliance's copy, rotated or mirrored per the field's `flip`. Give each element a `source` saying where its measurement came from.

`2026-rebuilt.json`: the field size and hubs come from WPILib's 2026 welded AprilTag layout (exact). The bumps, trenches and towers were measured from the top-down field render that ships with Elastic, to about 5 cm. Correct any element that's off, and add the trench clearance.

## Code

- `src/pathplanner.ts`: autos and paths into a timeline of poses (curve, heading, speed profile)
- `src/checks.ts`: the rules, each producing findings
- `src/field.ts`, `src/robot.ts`: the field and robot models, from data files
- `src/geometry.ts`: shapes, gaps and overlaps
- `src/report.ts`, `src/viewer.ts`: the text report and the viewer page
- `src/project.ts`, `src/cli.ts`: reading a robot project, and the command line

`npm test` runs the tests; `npm run typecheck` checks types.
