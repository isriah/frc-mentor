# Running FRC Mentor for your team

FRC Mentor was built by RoboLancers (FRC 321) mentors, but nothing in it is tied to one team. This guide sets up your own copy: your team's settings, your style guide and robot, and, if you want it for students under 18, your own server and API key.

You run everything yourself. Your mentors use their own Claude accounts, and your server uses your team's API key, so your usage and your students' conversations stay with your team.

## What you need

| To... | You need |
| :- | :- |
| Use the mentor yourself, and with students 18 or older | Claude Code, signed in with each person's own Claude account. A GitHub repository for your copy. |
| Offer it to students under 18 | Everything above, plus a free Cloudflare account, a Claude API key from an organization you control (ideally your school's or district's), and an adult who completes the privacy notice with the school. See [Students under 18](#5-students-under-18-optional). |
| Check PathPlanner autos | Nothing extra. `autocheck/` works for any team that uses PathPlanner. See `autocheck/README.md`. |

## 1. Make your own copy

The RoboLancers repository is public, so you can **fork it** on GitHub (then clone your fork and skip to step 2), or copy it into a new repository your team owns, public or private:

```bash
git clone https://github.com/isriah/frc-mentor.git
cd frc-mentor
git remote rename origin upstream
git remote add origin https://github.com/YOUR-ORG/YOUR-REPO.git
git push -u origin main
```

If you forked, add the original as `upstream` too: `git remote add upstream https://github.com/isriah/frc-mentor.git`. Keeping the `upstream` remote lets you pull in later improvements (see [Getting updates](#getting-updates)).

## 2. Put in your team's settings

Everything team-specific that the code needs is in one file, `team.json`, at the top of the repo:

```json
{
  "team": "Your Team Name",
  "repo": "your-org/your-repo",
  "extensionPublisher": "yourteam",
  "server": {
    "mentors": ["your-github-username"],
    "githubOrg": "your-github-org",
    "timeZone": "America/Chicago",
    "databaseId": ""
  }
}
```

| Setting | What it's for |
| :- | :- |
| `team` | Your team's name. Shown as "*team* programming mentors" when someone installs the plugin. |
| `repo` | The GitHub repository holding your copy, as `owner/name`. Claude Code installs the plugin from it, and students' "the mentor got this wrong" reports become issues there. |
| `extensionPublisher` | A short lowercase name for the VS Code extension's ID (`yourteam.frc-mentor`). Keep it different from other teams', and don't change it after students install the extension: a new ID is a different extension. |
| `server.mentors` | GitHub usernames that are always mentors on your server. You can add more mentors from the dashboard later. |
| `server.githubOrg` | Your team's GitHub organization. Its members can sign in as students without being added one by one. Use `""` to allow only people you add to the roster. |
| `server.timeZone` | Where your team is, like `America/New_York` or `America/Los_Angeles`. Daily spending limits reset at midnight here. |
| `server.databaseId` | Leave it `""` for now. You fill it in if you set up the server. |

Then copy the settings into the files that use them, and commit:

```bash
node scripts/configure-team.mjs
git add -A
git commit -m "Set up for our team"
git push
```

The script checks each value and tells you exactly what's wrong if one isn't right. Run it again any time you change `team.json`. `node scripts/configure-team.mjs --check` only reports files that don't match, and the server runs that check before every deploy, so it can't go out with another team's settings.

**Set up "the mentor got this wrong" reports.** Your copy already has the issue form (`.github/ISSUE_TEMPLATE/`). Create the label the reports use:

```bash
gh label create mentor-feedback --repo your-org/your-repo --description "Reports of bad mentor answers"
```

**If your repository is public, these reports are public too.** The mentor strips names before filing, but the report can quote the student's question and a few lines of code. Keep your repository private if that's a concern; the server's **Report bad answer** button (for students under 18) stays private either way.

## 3. Make it about your team

These files are your team's own content. The mentor reads them before reviewing code, giving style feedback, or suggesting anything about the robot. They're plain markdown: edit them like any document.

| File | What to put in it |
| :- | :- |
| `plugins/frc-mentor/skills/ref-season/SKILL.md` | **Replace this one first.** It describes RoboLancers' robot. Put in your WPILib version, vendor libraries, drivetrain, mechanisms, sensors, and this season's known problems. |
| `plugins/frc-mentor/skills/ref-style-guide/SKILL.md` | Your team's coding style rules. The starter rules are reasonable defaults; the ones marked **(team choice)** are where teams commonly differ. Keep rule IDs stable, since the mentor cites them. |
| `plugins/frc-mentor/skills/ref-exemplar-repos/SKILL.md` | Other teams' code you recommend students read. Only add repositories you've looked at yourself. |
| `plugins/frc-mentor/skills/ref-feature-catalog/SKILL.md` | Optional. Feature ideas the mentor can suggest. It works as is. |

When you're done, bump `version` in `plugins/frc-mentor/.claude-plugin/plugin.json` (for example `0.7.1` to `0.7.2`), commit, and push. Claude Code only picks up plugin changes when the version changes.

## 4. Use it

**Mentors, and students 18 or older,** use the plugin with their own Claude account. The plugin turns every session where it's on into mentor mode and blocks Claude from editing files, so turn it on in the robot-code folder only, never for a whole account.

In a terminal, in the robot-code folder. If your repository is private, each person also needs read access to it, and `gh auth login` followed by `gh auth setup-git` once on their computer, since Claude Code can't ask for a password during install.

```bash
claude plugin marketplace add your-org/your-repo
claude plugin install frc-mentor@frc-mentor --scope local
```

Or, to offer it to everyone who opens the robot code in Claude Code, commit `.claude/settings.json` in the robot repo based on `examples/robot-repo-settings.github.json` (it already points at your repository). See [Try it](README.md#try-it-mentor-pilot) in the README for testing it and using it in VS Code.

## 5. Students under 18 (optional)

Anthropic's consumer accounts are for people 18 and older. For younger students, FRC Mentor comes as a VS Code extension that talks to a server your team runs, on your team's API key. The server screens every message, keeps conversations for mentors to review, and enforces spending limits. Before setting it up, read [Student access](README.md#student-access) and [How it meets Anthropic's requirements for minors](README.md#how-it-meets-anthropics-requirements-for-minors) in the README. **Your team, school, or district is the organization offering it to minors, and is responsible for following Anthropic's usage policy and your school's rules.**

Follow [Set it up](README.md#set-it-up) in the README, with one difference: when `npx wrangler d1 create frc-mentor` prints a `database_id`, put it in `server.databaseId` in `team.json` and run `node scripts/configure-team.mjs` again (instead of editing `wrangler.jsonc` by hand). Then:

- **Complete `server/PRIVACY.md`** with your school before students use it. Every bracketed part is yours to fill in.
- **Add Anthropic's child-safety system prompt** to `server/prompts/safety.md`. Ask Anthropic for it when you set up the API organization.
- Send students to your server's `/install` page. The extension then updates itself from your server whenever you deploy.

## Getting updates

To bring in improvements from the RoboLancers copy:

```bash
git fetch upstream
git merge upstream/main
node scripts/configure-team.mjs
```

If git reports a conflict in one of your content files (`ref-season`, `ref-style-guide`, `ref-exemplar-repos`, `PRIVACY.md`), keep your version. Running the script afterward puts your settings back into any file the merge changed. Then bump the plugin version and push, and redeploy the server if you run one.
