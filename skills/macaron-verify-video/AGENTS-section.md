**Evidence: a video of what you did.**
When you are asked for a video, or when watching would explain your check better than reading it, show what you did as one short video: the steps you just performed, replayed on camera, with your own account of them as the narration. You write what you did; recording, voice, subtitles and editing are done for you.

1. Create the two files, each with an example to replace:
   ```sh
   evidence-video init verify
   ```
   - `$EVIDENCE_HOME/walkthroughs/verify.md`: what you did, in order, in the first person. One `### step-id` per thing you did on screen, with one or two short sentences: what you did, then what you saw ("I opened the container's menu. | Both ports are listed under Open Browser."). The `|` marks the click.
   - `$EVIDENCE_HOME/walkthroughs/verify.steps.ts`: the same step ids, in the same order, as Playwright clicks, with the selectors you already used (`ctx.page.locator('css selector')` works).
2. The recording starts its own copy of Podman Desktop with a fresh profile, already past the welcome page, next to the one you drive. So:
   - include the clicks that reach your screen;
   - what you created with `podman` is still there (the engine is shared). To make the recording repeatable, put those commands in the steps file's `setup` list (`'podman rm -f macaron-web || true'`, then the `podman run …`).
3. Check the clicks, then record and make the video:
   ```sh
   evidence-video rehearse verify   # seconds, no video
   evidence-video all verify        # one to three minutes: give this command a 10-minute timeout
   ```
   If a step fails, read the text snapshot of the page it names (`failure.aria.yml`), fix that step and try again. After two failed attempts, attach screenshots instead and say the video could not be made.
4. Attach the video named in `$EVIDENCE_HOME/out/report.json` (its `video` path is relative to `$EVIDENCE_HOME/out/`), and place it in your message like a screenshot, `![caption](attachment:<id>)` on a line of its own:
   ```sh
   macaron-agent attach "$EVIDENCE_HOME/out/verify/<file>.mp4" --kind video --caption "How I verified the change"
   ```

Keep it to eight steps or fewer, and say only what the screen shows. Don't click anything that leaves the application (a link that opens the system browser): `ctx.hover` it instead and say what it would do.

