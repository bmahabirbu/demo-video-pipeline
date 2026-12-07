// Entry point: `evidence-video <command> [name...]` (bin/evidence-video sets the folders).
//
// Turns what an agent did in the application into a video. The agent writes two small files,
// <name>.md (what it did, in its own words) and <name>.steps.ts (the same steps as clicks).
// Recording replays the clicks in a fresh copy of the application, on camera; the studio (a
// container) then lines the words up with the clicks, adds subtitles and renders the mp4.

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { DEMOS_DIR, OUT_ROOT, run } from '../studio/src/project.ts';
import { ATTEMPT_FOLDERS, DEMOS_ROOT, listDemoNames, readAttempt } from './demo.ts';
import { buildStudioImage, runStudio } from './studio.ts';

const STUDIO_COMMANDS = ['sync', 'voice', 'plan', 'subs', 'render', 'check', 'build', 'approve'];

const USAGE = `Usage: evidence-video <command> [name...] [--local] [--verbose]

  init <name>   Create <name>.md and <name>.steps.ts, with an example, in the walkthroughs folder
  rehearse      Run the steps as fast as they go, without video: do the clicks work?
  all           Record the steps on camera, then make the video; result in out/report.json
  record        Only record (raw.webm + record.json)
  build         Only make the video from the last recording (after changing the words)
  list          List walkthroughs

Walkthroughs: ${DEMOS_DIR}
Output:       ${OUT_ROOT}`;

const SCRIPT_TEMPLATE = (name: string): string => `---
title: What this video shows, for example "Verifying #123: the new Open Browser menu"
---

## Script

<!--
What you did, in order, in your own words. This comment is never spoken.

- One "### step-id" per thing you did on screen: usually one click and what it showed.
  Step ids are lowercase with dashes, and ${name}.steps.ts uses the same ids in the same order.
- Under each, one or two short sentences in the first person: what you did, then what you saw.
- A "|" marks the click: the words before it play while the cursor rests on its target, the
  click happens, and the words after it start once the new screen shows.
  With no "|", the line starts with the click.
- Something slow (a pull, a start-up) is a wait step: a "Label: ..." line and no sentence.
- Say only what the screen shows. Preparation done in a terminal belongs in one sentence of the
  first step ("I started a container that publishes two ports.").
- Add "voice: none" under the title for subtitles without a voice.
-->

### open-containers

I started a container that publishes two ports, then opened Containers. | It is listed as running.

### open-menu

I opened its menu. | Both ports are offered under Open Browser.
`;

const STEPS_TEMPLATE = (name: string): string => `import { defineSteps, show, wait } from '${join(DEMOS_ROOT, 'src', 'define.ts')}';

// The same steps as ${name}.md, as clicks. Each step gets ctx:
//   ctx.page                 the Playwright page of the application's window
//   ctx.click(locator)       glide the visible cursor to the element, then click it
//   ctx.hover(locator)       glide the cursor to the element and rest on it
//   ctx.type(locator, text)  click the field and type on camera
//   ctx.expect               Playwright's expect; end a step by waiting for what it shows
// show(id, ...) plays at normal speed; wait(id, ...) is sped up under its Label.
// The application starts with a fresh profile, already past the welcome page.
export default defineSteps({
  name: '${name}',
  // Shell commands run before the application starts, off camera: create what the steps show.
  setup: [],
  steps: [
    show('open-containers', async ctx => {
      await ctx.click(ctx.page.getByRole('link', { name: 'Containers' }));
      await ctx.expect(ctx.page.getByRole('heading', { name: 'containers' }).first()).toBeVisible();
    }),
    show('open-menu', async ctx => {
      await ctx.click(ctx.page.getByRole('button', { name: 'kebab menu' }).first());
      await ctx.expect(ctx.page.getByText('Open Browser').first()).toBeVisible();
    }),
  ],
});
`;

interface Flags {
  local: boolean;
  verbose: boolean;
}

/** The walkthroughs folder is outside any package: mark it as ES modules so the steps files can use import. */
async function prepareWalkthroughsFolder(): Promise<void> {
  await mkdir(DEMOS_DIR, { recursive: true });
  const marker = join(DEMOS_DIR, 'package.json');
  if (!existsSync(marker)) {
    await writeFile(marker, '{ "type": "module", "private": true }\n');
  }
}

async function init(name: string | undefined): Promise<number> {
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    console.error('Usage: evidence-video init <name>   (lowercase letters, digits and dashes)');
    return 2;
  }
  await prepareWalkthroughsFolder();
  const script = join(DEMOS_DIR, `${name}.md`);
  const steps = join(DEMOS_DIR, `${name}.steps.ts`);
  if (existsSync(script) || existsSync(steps)) {
    console.error(`${name} already exists in ${DEMOS_DIR}`);
    return 1;
  }
  await writeFile(script, SCRIPT_TEMPLATE(name));
  await writeFile(steps, STEPS_TEMPLATE(name));
  console.log(`Edit these two files, keeping their step ids the same:\n  ${script}\n  ${steps}`);
  console.log(`Then: evidence-video rehearse ${name}   and   evidence-video all ${name}`);
  return 0;
}

/** Record or rehearse. Returns the names that passed. */
async function record(names: string[], rehearse: boolean, flags: Flags): Promise<string[]> {
  await mkdir(OUT_ROOT, { recursive: true });
  const fromHere = createRequire(join(DEMOS_ROOT, 'package.json'));
  // The application logs a lot while it runs: keep it in a file unless asked for.
  const logFile = join(OUT_ROOT, 'record.log');
  const startedAt = Date.now();
  await run(
    process.execPath,
    [fromHere.resolve('@playwright/test/cli'), 'test', '-c', join(DEMOS_ROOT, 'playwright.config.ts')],
    {
      ...(flags.verbose ? { inherit: true } : { logFile }),
      allowFailure: true,
      env: { ...process.env, DEMOS: names.join(','), ...(rehearse ? { DEMO_REHEARSE: '1' } : {}) },
    },
  );

  const passed: string[] = [];
  for (const name of names) {
    const folderName = rehearse ? ATTEMPT_FOLDERS.rehearsal : ATTEMPT_FOLDERS.failed;
    const failed = await readAttempt(name, folderName);
    const latest = rehearse ? failed : (failed ?? (await readAttempt(name)));
    // A record.json older than this run is a previous attempt: this one wrote nothing.
    const attempt = latest && Date.parse(latest.recordedAt) >= startedAt ? latest : undefined;
    if (attempt?.passed) {
      passed.push(name);
      console.log(`PASS  ${name}: ${rehearse ? 'rehearsed' : 'recorded'} ${attempt.steps.length} steps`);
    } else if (attempt) {
      const folder = join(OUT_ROOT, name, folderName);
      console.log(`FAIL  ${name}: ${attempt.error ?? 'unknown error'}`);
      if (existsSync(join(folder, 'failure.aria.yml'))) {
        console.log(`      the page when it failed, as text: ${folder}/failure.aria.yml (picture: failure.png)`);
      } else {
        console.log('      it failed before the first step: the application did not start. Run it once more.');
      }
    } else {
      console.log(`FAIL  ${name}: the recorder wrote nothing`);
    }
  }
  if (passed.length < names.length && !flags.verbose) {
    console.log(`      full output: ${logFile}`);
  }
  return passed;
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  const flags: Flags = {
    local: rest.includes('--local') || process.env.DEMO_STUDIO === 'local',
    verbose: rest.includes('--verbose'),
  };
  const requested = rest.filter(arg => !arg.startsWith('--'));
  if (command === 'init') {
    return init(requested[0]);
  }
  if (command === 'studio-image') {
    await buildStudioImage();
    return 0;
  }
  if (!command || ![...STUDIO_COMMANDS, 'list', 'record', 'rehearse', 'all'].includes(command)) {
    console.log(USAGE);
    return command ? 2 : 0;
  }

  await prepareWalkthroughsFolder();
  const known = await listDemoNames();
  const unknown = requested.filter(name => !known.includes(name));
  if (unknown.length) {
    console.error(`Unknown: ${unknown.join(', ')}. Known: ${known.join(', ') || '(none; start with "init <name>")'}`);
    return 2;
  }
  const names = requested.length ? requested : known;
  const studio = (stage: string): Promise<number> => runStudio([stage, ...names], { local: flags.local });

  switch (command) {
    case 'list':
      console.log(known.join('\n'));
      return 0;
    case 'record':
    case 'rehearse': {
      const passed = await record(names, command === 'rehearse', flags);
      return passed.length === names.length ? 0 : 1;
    }
    case 'all': {
      const passed = await record(names, false, flags);
      if (passed.length === 0) {
        return 1;
      }
      const code = await studio('build');
      return passed.length === names.length ? code : 1;
    }
    default:
      return studio(command);
  }
}

process.exitCode = await main();
