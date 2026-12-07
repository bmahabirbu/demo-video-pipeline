// The application under the camera: Podman Desktop, built in a checkout.
//
// This is the one file that knows the application. It starts Electron on the checkout the way
// macaron's podman-desktop environment does, with a fresh profile, and hands steps only
// `ctx.page`: an agent works with selectors, not page objects.

import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { _electron as electron, type ElectronApplication, expect, type Page, test } from '@playwright/test';

import type { DemoApp } from './src/define.ts';

/** No page objects: steps use ctx.page with the selectors the agent already found. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface DemoPages {}

/** The Podman Desktop checkout, already built (`pnpm build`). */
function checkout(): string {
  const dir = process.env.EVIDENCE_APP_DIR ?? process.env.MACARON_WORK;
  if (!dir) {
    throw new Error('Set EVIDENCE_APP_DIR (or MACARON_WORK) to the built Podman Desktop checkout');
  }
  return dir;
}

/** The settings macaron's environment starts Podman Desktop with: no DevTools window, no telemetry prompt. */
const SETTINGS = {
  'preferences.OpenDevTools': 'none',
  'extensions.autoUpdate': false,
  'extensions.autoCheckUpdates': false,
  'telemetry.enabled': false,
  'telemetry.check': true,
};

export const app: DemoApp<DemoPages> = {
  test,
  expect,
  async productName(): Promise<string> {
    try {
      const product = JSON.parse(await readFile(join(checkout(), 'product.json'), 'utf-8')) as { name?: string };
      return product.name ?? 'Podman Desktop';
    } catch {
      return 'Podman Desktop';
    }
  },
  async launch(options): Promise<ElectronApplication> {
    const work = checkout();
    // A fresh profile every time, so two recordings of the same steps start the same.
    const home = await mkdtemp(join(tmpdir(), 'evidence-home-'));
    await mkdir(join(home, 'configuration'), { recursive: true });
    await writeFile(join(home, 'configuration', 'settings.json'), JSON.stringify(SETTINGS, undefined, 2));
    // The electron package exports the path of its binary.
    const executablePath = createRequire(join(work, 'package.json'))('electron') as string;
    return electron.launch({
      executablePath,
      args: [
        work,
        // Its own Electron data folder: Podman Desktop allows one instance per data folder, and
        // another one (the one the agent drives, or a person's own) may be running.
        `--user-data-dir=${join(home, 'electron-data')}`,
        // Linux runners restrict unprivileged user namespaces: no Chromium sandbox there.
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        ...options.extraArgs,
      ],
      env: { ...process.env, PODMAN_DESKTOP_HOME_DIR: home } as Record<string, string>,
      recordVideo: options.recordVideo,
    });
  },
  async firstPage(electronApp): Promise<Page> {
    const page = await electronApp.firstWindow();
    // A fresh profile opens on the welcome page: dismiss it, as the mcp-testing skill does.
    const skip = page.getByRole('button', { name: 'Skip' });
    const navigation = page.getByRole('navigation', { name: 'AppNavigation' });
    await expect(skip.or(navigation).first()).toBeVisible({ timeout: 120_000 });
    if (await skip.isVisible()) {
      await skip.click();
    }
    await expect(navigation).toBeVisible({ timeout: 30_000 });
    return page;
  },
  async close(electronApp): Promise<void> {
    // Podman Desktop stops its extensions before it quits, and keeps its window on macOS: a
    // plain close() can wait forever. Ask it to exit at once, as its own tests end up doing,
    // and force it if it has not gone after a few seconds.
    const child = electronApp.process();
    const gone = new Promise<void>(resolve => {
      if (child.exitCode !== null) {
        resolve();
      } else {
        child.once('exit', () => resolve());
      }
    });
    electronApp.evaluate(({ app: electron }) => electron.exit(0)).catch(() => undefined);
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    await gone;
    clearTimeout(timer);
  },
  pages: () => ({}),
};
