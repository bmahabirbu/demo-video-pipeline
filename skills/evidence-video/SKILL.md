---
name: evidence-video
description: >-
  Make a short narrated, subtitled video of steps in a desktop application (Podman Desktop with
  this repository's adapter) with the evidence-video command: write what happens on screen and
  the clicks that do it, rehearse, then record and build. Use when asked for a video, a
  walkthrough or a recording of how something is done or was checked in the application.
---

# Making a video with evidence-video

You write two small files. Filming, voice, subtitles and editing are plain scripts: they need
no AI and give the same video every time.

To film an extension loaded from a local checkout, also read
`skills/podman-desktop-extension-video/SKILL.md`.

## Before you start

Run every command from this repository's folder, as `bin/evidence-video …` (plain
`evidence-video` below, for short). These must be true; if one is not, say which and stop:

- The application's checkout is built. It is the folder in `EVIDENCE_APP_DIR`, or a
  `podman-desktop` folder next to this repository. For Podman Desktop,
  `packages/main/dist/index.cjs` must exist in it.
- Podman or Docker is running.

Your files go in `walkthroughs/` and results in `out/`, both inside the work folder: `work/`
in this repository, or the folder in `EVIDENCE_HOME` when that is set.

## Steps

1. **Create the two files**, each with an example to replace:

   ```sh
   evidence-video init <name>     # lowercase letters, digits and dashes
   ```

2. **Write the words** in `walkthroughs/<name>.md`. Keep the generated `title:` line and
   `## Script` heading. Under it, one `### step-id` per thing done on screen, with one or two
   short sentences. A `|` marks the click: the words before it play while the cursor rests on
   its target, the words after it once the new screen shows. With no `|`, as in a step that
   only hovers, the sentence starts when the step starts.

   Match the wording to the request: instructions for a how-to ("Open Images."), the first
   person for an account of what you did ("I opened Images.").

   ```markdown
   ### open-images

   Open Images. | Every image on the machine is listed here.
   ```

   A slow step (a pull, a start-up) is a wait: a `Label: ...` line and no sentence.

3. **Write the clicks** in `walkthroughs/<name>.steps.ts`: the same step ids in the same order.

   ```ts
   show('open-images', async ctx => {
     await ctx.click(ctx.page.getByRole('link', { name: 'Images' }));
     await ctx.expect(ctx.page.getByRole('region', { name: 'images' })).toBeVisible();
   }),
   ```

   - `ctx.click(locator)`, `ctx.hover(locator)`, `ctx.type(locator, text)` move the visible
     cursor. Use them, not `locator.click()`.
   - End each step with `ctx.expect(...)` on what the step shows.
   - A name in `getByRole` matches part of a label, so `Images` also finds `Disk Images`: add
     `exact: true` when a failure says two elements matched.
   - `show(id, …)` plays at normal speed; `wait(id, …)` is sped up under its Label.
   - Shell commands that prepare what the steps show go in the `setup` list. They run before
     the application starts, off camera. Make them repeatable (`podman rm -f x || true` first).
   - The application starts with a fresh profile, past its welcome page. It still shows the
     machine's real containers and images: they will be in the video, so tell the person.

4. **Rehearse** until it passes. It takes seconds and makes no video:

   ```sh
   evidence-video rehearse <name>
   ```

   When a step fails, the message names it. Read
   `out/<name>/rehearsal/failure.aria.yml`: the page at that moment, as text, with the roles
   and names to build a locator from. Fix that step and rehearse again. This is also how to
   find a locator you do not know: write your best guess, rehearse, read the snapshot.

   If it fails before the first step, the application did not start. Run it once more without
   changing anything. If that fails too, check the build (see "Before you start") and stop.

5. **Record and build** (one to three minutes; allow ten):

   ```sh
   evidence-video all <name>
   ```

6. **Read the result** in `out/report.json`: `status` and the `video` path, relative to `out/`.
   The video's length is in the command's output (`plan: 5.4s raw -> 22.6s`).
   Look at a few frames in `out/<name>/qa/` (two per sentence). The `-end` frame must show what
   its sentence says; in the `-start` frame the cursor may still be on its way. "None approved
   yet" in the output is about an optional review by a person: ignore it.
   Then give the person the video's full path.

## Rules

- Eight steps or fewer. Say only what the screen shows.
- Do not click anything that leaves the application, such as a link that opens the browser:
  `ctx.hover` it and say what it would do.
- Name anything you create with a clear prefix and remove it when you are done. Leave the
  person's other containers and images alone.
- After changing only the words, run `evidence-video build <name>`: no new recording is needed.
- Warnings in the report (a long still frame, a silence) do not fail the build. Report them;
  do not loop on rewriting to clear them.
- After two failed recordings of the same step, stop and say what fails.
