# Demo video pipeline

Turns a scripted walkthrough of an Electron application into a narrated, subtitled video.
A person or an AI writes what happens on screen and the clicks that do it; everything after
that is mechanical and gives the same video every time.

It was built for [Kaiden](https://github.com/openkaiden/kaiden) tutorials, then used unchanged
with macaron-bot on Podman Desktop: asked to verify a pull request and show how, the bot wrote
the script and the clicks, and this pipeline filmed and edited a 76-second video of its check.

## Getting started

The idea in both cases: prepare the machine once, then ask an AI assistant such as Claude Code
to make the video. The assistant follows a skill, writes the script and the clicks, and runs the
pipeline. You need Node.js 24, Podman (or Docker) running, and the application's own build tools.

### Podman Desktop

1. Clone this repository and install its one dependency:
   ```sh
   git clone https://github.com/bmahabirbu/demo-video-pipeline && cd demo-video-pipeline
   npm ci
   ```
2. Build the studio image, once (a few minutes, about 1.8 GB):
   ```sh
   podman build -t localhost/demo-studio:latest -f studio/Containerfile studio
   ```
3. Clone and build Podman Desktop, once:
   ```sh
   git clone https://github.com/podman-desktop/podman-desktop ../podman-desktop
   (cd ../podman-desktop && pnpm install && pnpm build)
   ```
4. Tell the pipeline where things are, in the terminal you will start the assistant from:
   ```sh
   export EVIDENCE_APP_DIR="$PWD/../podman-desktop"
   export EVIDENCE_HOME="$PWD/work"
   export PATH="$PWD/bin:$PATH"
   ```
5. Start the assistant in this folder and ask, for example:
   > Read skills/evidence-video/SKILL.md, then make a video showing where to pull an image in
   > Podman Desktop.
6. Done. The assistant reports the video's path; it is the `.mp4` in `work/out/<name>/`.

### Kaiden

Kaiden has the pipeline and the skill in its own tree (see "Use with Kaiden" below), so there
is nothing to clone from here.

1. Clone the branch and install:
   ```sh
   git clone -b demo-video-pipeline https://github.com/bmahabirbu/kaiden && cd kaiden
   pnpm install
   ```
2. Build Kaiden for recording, once and after application changes:
   ```sh
   pnpm run test:e2e:build
   ```
3. Start the assistant in the repository and ask, for example:
   > Make a demo video showing how to add a skill.

   It follows `.agents/skills/demo-video/SKILL.md`. The studio image is built on the first run.
4. Done. The video is the `.mp4` in `tests/demos/out/<name>/`.

## How it works

1. **The script is written.** Each step is a short sentence of narration (`<name>.md`) and the
   matching Playwright clicks (`<name>.steps.ts`). A `|` in a sentence marks the click.
2. **The steps are filmed.** The recorder replays the clicks in a fresh copy of the application,
   with a visible cursor, and logs when each step and click happened.
3. **The voice is generated.** The Kokoro model speaks each sentence, offline on the CPU.
4. **The edit is planned and made.** The footage is fitted around the voice: waits are sped up,
   dead time is cut, frames are held while a line finishes. Subtitles are added and ffmpeg
   renders the video in one pass.
5. **The result is checked.** Broken sound or overlapping lines fail the build, and two frames
   per sentence are saved for review.

Only step 1 needs a person or an AI. Each later stage reads the previous stage's file and
writes its own:

| Stage | Reads | Writes |
|---|---|---|
| record | `<name>.md`, `<name>.steps.ts` | `raw.webm`, `record.json` |
| sync | `raw.webm`, `record.json` | `events.json` |
| voice | `<name>.md` | `.wav` clips, `voice.json` |
| plan | `events.json`, `voice.json` | `edl.json` (the cut list) |
| subtitles | `edl.json` | `cues.json`, `subtitles.srt` |
| render | `edl.json`, `cues.json`, `raw.webm`, clips | the `.mp4`, `.srt`, `thumb.png` |
| check | the `.mp4`, `edl.json` | `qa.json`, `qa/` frames, `report.json` |

## What is in this repository

| Path | What it is |
|---|---|
| `src/` | The recorder: films the steps with Playwright. Runs next to the application. |
| `studio/` | Everything after filming, and the `Containerfile` of its image. Knows nothing about the application. |
| `app.ts` | The adapter: the one file that knows the application. This one launches Podman Desktop. |
| `bin/evidence-video` | The command. |
| `skills/evidence-video/` | Skill for an AI assistant making a video with this repository's command. |
| `skills/demo-video/` | Skill for an AI assistant writing a demo in the Kaiden repository. |
| `skills/macaron-verify-video/` | The instructions macaron-bot gets, to add to its environment's `AGENTS.md`. |
| `podman-desktop/example/` | The script and clicks macaron-bot wrote for podman-desktop#20415. |
| `kaiden/` | Kaiden's adapter, script template and one demo. |

## Build the studio image

Needs Podman or Docker. The image is about 1.8 GB: Node.js 24, ffmpeg, the Kokoro voice model,
a headless Chromium for the subtitles, and fonts. It runs offline, with no GPU and no keys.

```sh
podman build -t localhost/demo-studio:latest -f studio/Containerfile studio
```

`evidence-video studio-image` runs the same build, and `evidence-video all` builds the image
when it is missing. Set `DEMO_STUDIO_IMAGE` to use an image from a registry, and
`CONTAINER_ENGINE=docker` for Docker.

## Use with Podman Desktop

Needs Node.js 24, a container engine, and a Podman Desktop checkout that is built (`pnpm build`).

```sh
npm ci
export EVIDENCE_APP_DIR=/path/to/podman-desktop    # the built checkout
export EVIDENCE_HOME=/path/to/a/work/folder        # scripts, output and voice cache go here
export PATH="$PWD/bin:$PATH"

evidence-video init verify       # creates walkthroughs/verify.md and verify.steps.ts to fill in
evidence-video rehearse verify   # seconds, no video: do the clicks work?
evidence-video all verify        # films, then builds the video; result in out/report.json
```

To run the example macaron-bot wrote (it starts three nginx containers named `macaron-…`):

```sh
EVIDENCE_HOME="$PWD/podman-desktop/example" evidence-video all verify
```

**With macaron-bot.** Nothing in macaron changes. Its Podman Desktop environment needs this
command on the bot's PATH, the studio image, and the section in
`skills/macaron-verify-video/AGENTS-section.md` added to the environment's `AGENTS.md`. The bot
then verifies as usual, writes the two files from what it just did, runs the two commands, and
attaches the video with `macaron-agent attach --kind video`.

## Use with Kaiden

Kaiden's adapter uses Kaiden's own end-to-end page objects, which only resolve inside its
repository. So Kaiden carries the same recorder and studio in its tree, at `tests/demos`, on the
`demo-video-pipeline` branch of [bmahabirbu/kaiden](https://github.com/bmahabirbu/kaiden). It is
not in upstream Kaiden. The studio image is the same one.

```sh
pnpm demo rehearse add-a-skill   # check the clicks
pnpm demo all add-a-skill        # film and build
pnpm demo approve add-a-skill    # mark the review frames as looked at
```

There a demo is `tests/demos/demos/<name>.md` plus `<name>.demo.ts`, and steps can use Kaiden's
page objects through `ctx.pages`. `kaiden/` here holds that adapter, the script template and one
demo; `skills/demo-video/SKILL.md` is the skill an AI assistant follows to write one.

## Another application

Replace `app.ts`: how to launch the application, how to get its first window past any welcome
page, how to close it, and its name. Nothing else is application-specific.

## Status

- Tested on macOS: Kaiden demos, and the Podman Desktop example above, filmed and built through
  the container. The studio's unit tests pass (`npm ci && npm test` in `studio/`).
- Not tested: Linux with a virtual display (it must be at least 1920×1080), pulling the image
  from a registry, Docker.
- The macaron-bot run was one pull request, on a developer machine, with nothing posted to GitHub.
- Getting started for Podman Desktop was tried from a fresh clone by an assistant given only the
  skill: it produced a 22-second video in three rehearsals and one recording.
- Known: the first start of Podman Desktop after the machine has sat idle sometimes stalls on a
  loaded but unfinished window. The cause is not known. The adapter waits 60 seconds, prints what
  the window shows, and starts the application once more.

## Licence

Apache-2.0.
