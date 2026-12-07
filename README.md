# Demo video pipeline

Turns a scripted walkthrough of an Electron application into a narrated, subtitled video.
A person or an AI writes what to say and what to click. The rest is plain scripts, and gives
the same video every time.

Built for [Kaiden](https://github.com/openkaiden/kaiden) tutorials. Also used with macaron-bot
on Podman Desktop, where the bot filmed how it verified a pull request.

## Getting started

Set the machine up once, then ask an AI assistant such as Claude Code for a video.

You need Node.js 24, pnpm, and Podman running (or Docker, with `CONTAINER_ENGINE=docker`).

### Podman Desktop

**1. Set up.** Paste this in the folder where both checkouts should go:

```sh
git clone https://github.com/bmahabirbu/demo-video-pipeline
git clone https://github.com/podman-desktop/podman-desktop
(cd podman-desktop && pnpm install && pnpm build)
cd demo-video-pipeline
npm ci
podman build -t localhost/demo-studio:latest -f studio/Containerfile studio
```

The two builds take a few minutes each. The studio image is about 1.8 GB.

**2. Ask.** Start the assistant in the `demo-video-pipeline` folder (`claude` for Claude Code):

> Read skills/evidence-video/SKILL.md, then make a video showing where to pull an image in
> Podman Desktop.

**3. Watch.** The video is the `.mp4` in `work/out/<name>/`. It shows your machine's real
containers and images.

To do it by hand:

```sh
bin/evidence-video init <name>       # creates work/walkthroughs/<name>.md and <name>.steps.ts
bin/evidence-video rehearse <name>   # seconds, no video: do the clicks work?
bin/evidence-video all <name>        # films, then builds the video
```

Options:

- `EVIDENCE_APP_DIR`: a Podman Desktop checkout somewhere else.
- `EVIDENCE_HOME`: another work folder. The example macaron-bot wrote runs with
  `EVIDENCE_HOME="$PWD/podman-desktop/example" bin/evidence-video all verify` (it starts three
  nginx containers named `macaron-…`).

### A Podman Desktop extension

Any extension can be filmed from its own checkout, for example to show a pull request.

**1. Set up.** Do the Podman Desktop setup above, then build the extension in its checkout
(`pnpm install && pnpm build`, or what its README says).

**2. Ask.** Start the assistant in the `demo-video-pipeline` folder:

> Read skills/podman-desktop-extension-video/SKILL.md, then make a short video of what
> pull request 123 of the bootc extension changes. The extension is in ../extension-bootc.

**3. Watch.** The video is the `.mp4` in `work/out/<name>/`, as before.

What the walkthrough does:

- **Loads the extension on camera**, sped up, the way a developer does: it turns on Development
  Mode, then adds the extension's folder under Extensions > Local Extensions.
- **Works in the extension's pages.** They are webviews: a step gets one with `ctx.webview()`
  and clicks in it as usual. The cursor is drawn over it.
- **Can prepare a profile.** A `profile` folder named in the steps file is laid over the fresh
  profile before Podman Desktop starts: settings the extension reads, or data it needs.

`skills/podman-desktop-extension-video/` covers every extension. What is particular to one goes
in a skill of its own next to it, such as `skills/ai-lab-video/` for Podman AI Lab.

### Kaiden

Kaiden has its own copy of the pipeline, on a branch of a fork. Nothing is cloned from here.

**1. Set up:**

```sh
git clone -b demo-video-pipeline https://github.com/bmahabirbu/kaiden
cd kaiden
pnpm install
pnpm run test:e2e:build    # again after changing the application
```

**2. Ask.** Start the assistant in the `kaiden` folder:

> Make a demo video showing how to add a skill.

**3. Watch.** The video is the `.mp4` in `tests/demos/out/<name>/`. The studio image is built on
the first run.

By hand: `pnpm demo rehearse <name>`, then `pnpm demo all <name>`.

### macaron-bot

macaron itself does not change. Its Podman Desktop environment needs:

- this repository's command on the bot's PATH,
- the studio image,
- the section in `skills/macaron-verify-video/AGENTS-section.md`, added to its `AGENTS.md`.

Asked to verify a pull request with a video, the bot verifies as usual, writes the script and
the clicks from what it just did, builds the video, and attaches it to its reply.

## How it works

1. **Write.** Each step is a sentence to say (`<name>.md`) and the Playwright clicks that do it
   (`<name>.steps.ts`). A `|` in the sentence marks the click.
2. **Film.** The recorder replays the clicks in a fresh copy of the application, with a visible
   cursor, and notes when each step and click happened.
3. **Voice.** The Kokoro model speaks each sentence, offline, on the CPU.
4. **Edit.** The footage is fitted around the voice: waits are sped up, dead time is cut, a
   frame is held while a line finishes. Subtitles go on, and ffmpeg renders in one pass.
5. **Check.** Missing sound or overlapping lines fail the build. Two frames per sentence are
   saved for review.

Only step 1 needs a person or an AI. Each later stage reads files and writes its own:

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

Steps 3 to 5 run in one container image, built from `studio/Containerfile`: Node.js 24, ffmpeg,
the Kokoro voice model, a headless Chromium for the subtitles, and fonts. It works offline, with
no GPU and no keys, and knows nothing about the application filmed.

`all` builds the image when it is missing. Set `DEMO_STUDIO_IMAGE` to use one from a registry.

## Repository layout

```
demo-video-pipeline/
├── src/                  the recorder: films the steps with Playwright
├── studio/               voice, edit, subtitles, checks, and the Containerfile
├── app.ts                the adapter: the one file that knows the application (Podman Desktop)
├── bin/evidence-video    the command
├── skills/               what an AI assistant reads
│   ├── evidence-video/                    any Podman Desktop video
│   ├── podman-desktop-extension-video/    any extension, on top of evidence-video
│   ├── ai-lab-video/                      Podman AI Lab's specifics, on top of the extension skill
│   ├── demo-video/                        Kaiden's skill, used inside the Kaiden repository
│   └── macaron-verify-video/              the section macaron-bot gets in its AGENTS.md
├── podman-desktop/example/   the script and clicks macaron-bot wrote for podman-desktop#20415
└── kaiden/                   an example for another application: Kaiden's adapter and one demo
```

**Another application.** `app.ts` is the only file that knows the application, and it can be
adapted to any Electron application: how to launch it, get its first window past any welcome
page, and close it. `kaiden/` is an example of that for Kaiden.

## Status

- **Tested on macOS:** Kaiden demos, the Podman Desktop example, an AI Lab pull request and a
  tour of the bootc extension. The studio's unit tests pass (`npm ci && npm test` in `studio/`).
- **Tried by assistants given only a skill:** a Podman Desktop video from a fresh clone, and the
  bootc tour.
- **macaron-bot:** one pull request, on a developer machine, nothing posted to GitHub.
- **Not tested:** Linux with a virtual display (it must be at least 1920×1080), Docker, an image
  pulled from a registry.
- **Known issue:** the first start of Podman Desktop after the machine sat idle sometimes
  stalls. The cause is unknown. The adapter waits 60 seconds and starts it once more.

## Licence

Apache-2.0.
