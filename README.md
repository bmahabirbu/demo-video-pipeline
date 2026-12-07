# Demo video pipeline

Turns a scripted walkthrough of an Electron application into a narrated, subtitled video.
A person or an AI writes what happens on screen and the clicks that do it; everything after
that is mechanical and gives the same video every time.

It was built for [Kaiden](https://github.com/openkaiden/kaiden) tutorials, then used unchanged
with macaron-bot on Podman Desktop: asked to verify a pull request and show how, the bot wrote
the script and the clicks, and this pipeline filmed and edited a 76-second video of its check.

## Getting started

Prepare the machine once, then ask an AI assistant such as Claude Code for a video. The
assistant follows a skill, writes the script and the clicks, and runs the pipeline.

You need Node.js 24, pnpm, and Podman running (or Docker, with `CONTAINER_ENGINE=docker`).

### Podman Desktop

**1. Set up, once.** Paste this in a terminal, in the folder where both checkouts should go:

```sh
git clone https://github.com/bmahabirbu/demo-video-pipeline
git clone https://github.com/podman-desktop/podman-desktop
(cd podman-desktop && pnpm install && pnpm build)
cd demo-video-pipeline
npm ci
podman build -t localhost/demo-studio:latest -f studio/Containerfile studio
```

It builds Podman Desktop and the studio image (about 1.8 GB), a few minutes each.

**2. Start the assistant** in the `demo-video-pipeline` folder (for Claude Code: `claude`) and
ask, for example:

> Read skills/evidence-video/SKILL.md, then make a video showing where to pull an image in
> Podman Desktop.

**3. Done.** The assistant reports the video's path: the `.mp4` in `work/out/<name>/`.

The video shows your machine's real containers and images. To make one by hand, the assistant's
commands are:

```sh
bin/evidence-video init <name>       # creates work/walkthroughs/<name>.md and <name>.steps.ts
bin/evidence-video rehearse <name>   # seconds, no video: do the clicks work?
bin/evidence-video all <name>        # films, then builds the video
```

**An extension.** To film any extension built from its own checkout, such as a pull request in
its repository, ask for example:

> Read skills/podman-desktop-extension-video/SKILL.md, then make a short video of what
> pull request 123 of the bootc extension changes. The extension is in ../extension-bootc.

That skill is for every extension. What is particular to one extension is in a skill of its own
next to it: `skills/ai-lab-video/` for Podman AI Lab.

The walkthrough loads the extension from its folder on camera, works in its pages (webviews,
through `ctx.webview()`), and can name a `profile` folder: settings and extension storage laid
over the fresh profile before Podman Desktop starts.

A Podman Desktop checkout elsewhere: set `EVIDENCE_APP_DIR`. Another work folder: set
`EVIDENCE_HOME`. The example macaron-bot wrote (it starts three nginx containers named
`macaron-…`) runs with `EVIDENCE_HOME="$PWD/podman-desktop/example" bin/evidence-video all verify`.

### Kaiden

Kaiden carries the same recorder, studio and skill in its own tree, because its adapter uses
Kaiden's end-to-end page objects, which only resolve inside its repository. So there is nothing
to clone from here. It is on a branch of a fork, not in upstream Kaiden.

**1. Set up, once.** Paste this in a terminal:

```sh
git clone -b demo-video-pipeline https://github.com/bmahabirbu/kaiden
cd kaiden
pnpm install
pnpm run test:e2e:build
```

Run `pnpm run test:e2e:build` again after changing the application.

**2. Start the assistant** in the `kaiden` folder and ask, for example:

> Make a demo video showing how to add a skill.

It follows `.agents/skills/demo-video/SKILL.md`. The studio image is built on the first run.

**3. Done.** The video is the `.mp4` in `tests/demos/out/<name>/`.

By hand: `pnpm demo rehearse <name>`, `pnpm demo all <name>`, and `pnpm demo approve <name>` to
mark the review frames as looked at. There a demo is `tests/demos/demos/<name>.md` plus
`<name>.demo.ts`, and steps can use Kaiden's page objects through `ctx.pages`.

### macaron-bot

Nothing in macaron changes. Its Podman Desktop environment needs three additions: this
repository's command on the bot's PATH, the studio image, and the section in
`skills/macaron-verify-video/AGENTS-section.md` added to the environment's `AGENTS.md`. Asked to
verify a pull request with a video, the bot verifies as usual, writes the two files from what
it just did, runs `rehearse` and `all`, and attaches the video with
`macaron-agent attach --kind video`.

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

## The studio image

`studio/Containerfile` builds it: Node.js 24, ffmpeg, the Kokoro voice model, a headless
Chromium for the subtitles, and fonts. It does everything after filming, offline, with no GPU
and no keys, and knows nothing about the application filmed: Kaiden and Podman Desktop use the
same image.

`bin/evidence-video studio-image` runs the same build as the command above, and `all` builds the
image when it is missing. Set `DEMO_STUDIO_IMAGE` to use an image from a registry.

## What is in this repository

One working pipeline, set up for Podman Desktop, plus reference copies of the parts that differ
for Kaiden.

```
demo-video-pipeline/
├── src/                  the recorder: films the steps with Playwright, next to the application
├── studio/               everything after filming (voice, edit, subtitles, checks) + Containerfile
├── app.ts                the adapter: the one file that knows the application (Podman Desktop)
├── bin/evidence-video    the command
├── skills/               what an AI assistant reads
│   ├── evidence-video/                    any Podman Desktop video
│   ├── podman-desktop-extension-video/    any extension built from a local checkout, on top of it
│   ├── ai-lab-video/                      what is particular to Podman AI Lab, on top of that
│   ├── demo-video/                        Kaiden's skill, used inside the Kaiden repository
│   └── macaron-verify-video/              the section macaron-bot gets in its AGENTS.md
├── podman-desktop/example/   the script and clicks macaron-bot wrote for podman-desktop#20415
└── kaiden/                   Kaiden's adapter, script template and one demo: reference only
```

**Why `kaiden/` is a folder of copies and not live code.** Kaiden's adapter imports Kaiden's own
end-to-end test helpers and page objects, and those paths only resolve inside the Kaiden
repository. So Kaiden keeps a full copy of the recorder, the studio and its skill in its own
tree (`tests/demos`), and that copy makes its videos. The files in `kaiden/` here show what
differs for a second application: the adapter, the script template and one real demo, to compare
with the root `app.ts`.

The studio therefore exists in two places: a fix to it goes to both.

For another application, replace `app.ts`: how to launch it (with the walkthrough's `profile`
folder, if it names one, laid over the fresh profile), how to get its first window past any
welcome page, how to close it, and its name. Nothing else is application-specific: the recorder
knows `<webview>` elements, not Podman Desktop's extensions.

## Status

- Tested on macOS: Kaiden demos, and the Podman Desktop example above, filmed and built through
  the container. The studio's unit tests pass (`npm ci && npm test` in `studio/`).
- Getting started for Podman Desktop was tried from a fresh clone by an assistant given only the
  skill: it produced a 22-second video in three rehearsals and one recording.
- Extensions, on macOS: a pull request's change in Podman AI Lab, and a tour of the bootc
  extension by an assistant given only the general extension skill (two rehearsals, one locator
  to fix).
- The macaron-bot run was one pull request, on a developer machine, with nothing posted to GitHub.
- Not tested: Linux with a virtual display (it must be at least 1920×1080), pulling the image
  from a registry, Docker.
- Known: the first start of Podman Desktop after the machine has sat idle sometimes stalls on a
  loaded but unfinished window. The cause is not known. The adapter waits 60 seconds, prints what
  the window shows, and starts the application once more.

## Licence

Apache-2.0.
