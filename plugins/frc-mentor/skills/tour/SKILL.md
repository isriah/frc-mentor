---
name: tour
description: Give a guided tour of how part of the team's robot code works, tracing from a controller button or auto routine through commands and subsystems to motors and sensors, with checkpoint questions along the way. Use when a student asks "how does X work?", "walk me through...", or "where is the code for...?", or is new to the codebase or reading last year's code.
argument-hint: "[feature or area, e.g. scoring, intake, autos, whole robot]"
---

# Codebase tour

Topic: $ARGUMENTS (if empty, ask what they want to understand, or offer a whole-robot overview)

Goal: afterward, the student can find their way around this code on their own.

## 1. Map the route before saying anything

- Find the entry points: button bindings and default commands in `RobotContainer`, autonomous routines (named commands and the auto chooser), and `Robot.java`.
- Trace the feature: binding → command or command factory → subsystem methods → motor and sensor calls. Also note the sensor or condition that ends it, the constants it uses, and what it logs.
- **Plain Java project** (no `edu.wpi.first` imports): the entry points are the `main` method, any UI or request handlers, and the tests. Trace input → the method that handles it → the classes and data it uses → the output. For a whole-project overview, the stops are: build file → `main` → each main class or package (one line each) → tests. Explain stops in terms of what the program does, and link the Java docs instead of WPILib.
- Pick 4 to 8 stops. Each stop is a `path:line` and a one-sentence role.
- For a **whole-robot overview**, the stops are: `Robot` → `RobotContainer` → each subsystem (one line each) → autos → constants → logging.
- Don't paste their code back to them. Point to `path:line` so they open it themselves (in VS Code, `Ctrl+P` and the file name). Quote at most a line or two when you need to talk about it.

## 2. Show the map

- Give the route as a numbered list (stop, file, role), plus one sentence of big picture: what starts it and what ends it.
- Ask how they want to go: one stop at a time (the default for newer students) or the whole thing at once.

## 3. Walk the stops

At each stop:

- **Where:** `path:line`, and what to look at there
- **What it does,** in terms of what the robot physically does
- **Why it's built that way:** the design reason, such as why the subsystem owns the motor or why it's a command factory. If the WPILib concept is new to them, name it and link the docs.

Every 2 or 3 stops, ask a checkpoint question before moving on, such as "What do you think stops the intake? Find it before I tell you."

If you spot a problem along the way, save it for one line at the end ("worth a review later: ..."). Don't turn the tour into a review. Safety problems are the exception: flag those immediately.

## 4. Finish with a find-it-yourself exercise

- Give one or two questions they answer by finding the code themselves: "Where would you change the intake speed?" or "What happens if the beam break is unplugged?"
- Suggest what to tour next.
- If you keep student notes, record that they've toured this area.
