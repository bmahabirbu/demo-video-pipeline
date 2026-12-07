---
name: podman-desktop-extension-video
description: >-
  Make a short narrated video of any Podman Desktop extension built from a local checkout, often
  to show a pull request: load the extension from its folder on camera, film its pages (webviews)
  and what it adds to Podman Desktop, and prepare its storage and settings in the fresh profile.
  Use when asked for a video, demo or walkthrough of an extension, or of a pull request in an
  extension's repository. Builds on the evidence-video skill. An extension with a skill of its
  own (AI Lab: ai-lab-video) adds its specifics there.
---

# Filming a Podman Desktop extension

Read `skills/evidence-video/SKILL.md` first and follow it: the two files, `rehearse`, `all`, the
rules. This skill adds what an extension needs on top. If the extension has a skill of its own
in `skills/` (AI Lab: `skills/ai-lab-video/SKILL.md`), read that too: it has the names, settings
and data of that extension.

The recorder starts Podman Desktop with a fresh profile, so the extension is not installed:
the walkthrough loads it from its folder in its first step, the way a developer does.

An extension in Podman Desktop's own `extensions/` folder (podman, kind, compose and the like)
is part of the built checkout and already loaded: skip the loading step, and rebuild the
checkout after changing it.

## Before you start

These must be true, besides what evidence-video lists. If one is not, say which and stop.

- **The extension's checkout is on the right code.** For a pull request, its branch. Do not
  switch the branch of someone's checkout: look for a worktree already on it
  (`git worktree list`), or add one (`git worktree add ../<repo>-pr-<n> <branch>`, then the
  repository's install command in it).
- **It is built** (`pnpm build`, or what its README says). The folder to load is the one whose
  `package.json` has a `main` pointing at a built file that exists: the repository root, or a
  package inside it (often `packages/backend`).
- **The feature can show on this machine.** Read where the change is enabled: some features
  depend on the platform, the architecture, a GPU or a provider. If it cannot show here, ask the
  person before going on. If they agree to a demo-only patch, keep it uncommitted, rebuild,
  film, then revert it, rebuild, and say in your report what the video shows that a normal
  build would not.

Read three things in that `package.json` now, for later: `publisher` and `name` (the storage
folder is `<publisher>.<name>`), and `contributes.configuration.properties` (the extension's
settings and their defaults).

## The steps

### Load the extension, in a wait step

Copy this as the first step, changing only the folder. It ends when the folder's row in the
Local extensions table says `started`, which holds for any extension, with or without a page of
its own.

```ts
const EXTENSION = '/absolute/path/to/the/folder/to/load';

wait('load-extension', async ctx => {
  const page = ctx.page;
  await ctx.click(page.getByRole('link', { name: 'Settings' }));
  await ctx.click(page.getByRole('link', { name: 'Preferences' }));
  await ctx.type(page.getByRole('textbox', { name: 'search preferences' }), 'Development Mode');
  // the switch's label covers it: click the label
  await ctx.click(page.locator('label[for="input-standard-extensions.developmentMode"]'));
  // the Local extensions tab reads the setting when it opens: let the change land first
  await ctx
    .expect(async () => {
      const on = await page.evaluate(() =>
        (window as unknown as { getConfigurationValue(key: string): Promise<unknown> }).getConfigurationValue(
          'extensions.developmentMode',
        ),
      );
      ctx.expect(on).toBe(true);
    })
    .toPass();
  await ctx.click(page.locator('nav[aria-label="AppNavigation"] a[href="/extensions"]'));
  await ctx.click(page.getByRole('button', { name: 'Local Extensions' }));
  await ctx.mockOpenDialog([EXTENSION]);
  await ctx.click(page.getByRole('button', { name: 'Add a local folder extension...' }));
  await ctx
    .expect(page.getByRole('row', { name: EXTENSION }).getByRole('cell', { name: 'started', exact: true }))
    .toBeVisible({ timeout: 60_000 });
}),
```

In the script: `Label: Loading <extension> from the pull request's branch`. It plays sped up.

If the row never says `started`, the extension did not start: the failure snapshot shows the
row's state, and `out/record.log` has the application's output. Fix the build, not the step.

For a second extension, repeat the last three lines with its folder.

### Find what the extension adds

After loading, an extension shows up in one or more of these places. Its `package.json`
(`contributes`) and its source say which:

- **A page of its own**: an entry in the left navigation, named by the extension. It opens a
  webview: see the next section.
- **Parts of Podman Desktop's own pages**: a provider under Settings > Resources, a status bar
  item, an action in a container's or image's menu, an onboarding flow, settings under
  Settings > Preferences. These are in `ctx.page`, filmed as in evidence-video.

### Work in the extension's page

An extension's page is a webview: a page of its own, not part of `ctx.page`. Open it from the
navigation first, then get it with `ctx.webview()`: the page of the webview on screen. Locate
its elements there. `ctx.click`, `ctx.hover` and `ctx.type` work on them as usual, and the
cursor is drawn over the webview.

```ts
show('open-list', async ctx => {
  await ctx.click(ctx.page.getByRole('link', { name: '<the extension's navigation entry>' }));
  const ext = await ctx.webview();
  await ctx.click(ext.getByRole('link', { name: '<a section of its page>' }));
  await ctx.expect(ext.getByRole('button', { name: '<what that section shows>' })).toBeVisible();
}),
```

Call `ctx.webview()` again at the start of each step that uses it, and after opening another
extension's page. Keys for the webview go through it too: `await ext.keyboard.press('Escape')`.

When a step fails in the webview, its elements are in
`out/<name>/rehearsal/failure.webview.aria.yml`, not in `failure.aria.yml`. To learn a page you
do not know, end a step with your best guess, rehearse, and read that file.

Reaching a page inside an extension often takes several clicks: its navigation entry, a section,
a button. The words after the `|` start at the step's first click, so they would play over the
screens in between. Call `ctx.cue()` right before the click that shows what those words say:

```ts
show('new-item', async ctx => {
  await ctx.click(ctx.page.getByRole('link', { name: '<navigation entry>' }));
  const ext = await ctx.webview();
  await ctx.click(ext.getByRole('link', { name: '<section>' }));
  ctx.cue(); // the words after the | start here
  await ctx.click(ext.getByRole('button', { name: '<button that opens the form>' }));
  await ctx.expect(ext.getByRole('button', { name: '<the form's own button>' })).toBeVisible();
}),
```

### Prepare the profile

What the extension must find already there goes in a folder next to the walkthrough, named in
the steps file. It is copied over the fresh profile before Podman Desktop starts:

```ts
export default defineSteps({
  name: '<name>',
  profile: '<name>.profile', // walkthroughs/<name>.profile/
  ...
```

```
walkthroughs/<name>.profile/
  configuration/settings.json                 added to the recorder's own settings
  extensions-storage/<publisher>.<name>/...   the extension's storage
```

`settings.json` is one flat object of setting ids, as in
`contributes.configuration.properties`: `{ "<extension>.<setting>": <value> }`.

Use the profile for:

- **Settings the extension reads when it starts**, such as a data folder. Point at data already
  on the machine rather than copying or downloading it on camera.
- **Ports.** The person's own Podman Desktop is probably running, with the same extension on its
  default ports. If the extension listens on a port, give the recorded one another, or it shows
  an error.
- **Banners and prompts** that would take up the screen: turn them off by their setting.
- **Data files** the change needs. Say in your report what you added: the video shows it as if
  it were there all along.

No profile is needed when the extension works from a fresh start. The profile holds absolute
paths of this machine: it belongs in the work folder, not in a repository.

### Containers, images and machines the extension creates

If the walkthrough makes the extension create something on the machine, remove it before (in
`setup`, in case a run stopped half-way) and after (in `cleanup`). Find it by a label or a name
the extension sets (`podman inspect` one it created), so the person's own are left alone:

```ts
import { execSync } from 'node:child_process';

const REMOVE = `podman rm -f $(podman ps -aq --filter 'label=<a label the extension sets>') 2>/dev/null || true`;

export default defineSteps({
  setup: [REMOVE],
  ...
  cleanup: async () => {
    execSync(REMOVE, { stdio: 'inherit' });
  },
});
```

A slow start (pulling an image, a server getting ready) is a `wait` step. Wait for what the page
shows when it is done, with a long enough timeout.

## Report

Besides what evidence-video asks: which folder and commit the extension was loaded from, what
the profile added, any demo-only patch and that it was reverted, and which of the person's own
containers or data show in the video.
