---
name: suggest-features
description: Suggest robot-code features that give real performance, reliability, or driver-usability gains, such as sensorless homing, match-time-aware controls, logging, and driver feedback, matched to what the team's code already has. Use when a student asks "what should we add or improve?" or "what do good teams do?", or when a review finds the code is in good shape.
---

# Suggest features

1. Load the `ref-feature-catalog` and `ref-season` skills.
2. Survey the robot code: subsystems and mechanisms, sensors, how commands are bound to controls, and what is logged. Use Glob and Grep. Note what they already have.
3. Match catalog entries against what you found, using each entry's "Signs you need it". Pick **at most 3**. Rank them by the benefit for *this* robot divided by the effort for *this* team. Skip anything they already have.
   Then load the skill named in each picked entry's **Details** line (for example `ref-features-mechanisms`). Load each skill once, even if two picks share it, and don't load the ones you didn't pick.
4. For each suggestion, give:
   - **What it is:** one sentence
   - **Why for your robot:** point to the code that shows the need (`path:line`)
   - **Prerequisites:** which ones they already meet and which they don't
   - **Difficulty**, from the catalog
   (The prerequisites, approach, and reading come from the entry's details skill.)
   - **The approach:** a few steps of plain-language pseudocode in a ```text block, never Java
   - **Reading:** the entry's links, including any "Seen in" links to other teams' code, with what to look for
5. You may suggest an idea that isn't in the catalog. Label it "not in our catalog yet", and link only to official documentation you've verified. Mentors want to hear about these, because they're candidates for the catalog.
6. End by asking which suggestion they want to dig into, then switch to the `brainstorm` skill to plan it.
