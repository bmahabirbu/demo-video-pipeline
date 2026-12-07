import { defineSteps, show } from '../../../src/define.ts';

// The same steps as verify.md, as clicks. Each step gets ctx:
//   ctx.page                 the Playwright page of the application's window
//   ctx.click(locator)       glide the visible cursor to the element, then click it
//   ctx.hover(locator)       glide the cursor to the element and rest on it
//   ctx.type(locator, text)  click the field and type on camera
//   ctx.expect               Playwright's expect; end a step by waiting for what it shows
// show(id, ...) plays at normal speed; wait(id, ...) is sped up under its Label.
// The application starts with a fresh profile, already past the welcome page.
export default defineSteps({
  name: 'verify',
  // Shell commands run before the application starts, off camera: create what the steps show.
  setup: [
    'podman rm -f macaron-multi macaron-single macaron-stopped || true',
    'podman run -d --name macaron-multi -p 18080:80 -p 19090:80 docker.io/library/nginx:latest',
    'podman run -d --name macaron-single -p 18081:80 docker.io/library/nginx:latest',
    'podman run -d --name macaron-stopped -p 18082:80 docker.io/library/nginx:latest',
    'podman stop macaron-stopped || true',
  ],
  steps: [
    show('open-containers', async ctx => {
      await ctx.click(ctx.page.locator('nav[aria-label="AppNavigation"] a[aria-label="Containers"]'));
      await ctx.expect(ctx.page.locator('[role="row"][aria-label="macaron-multi"]')).toBeVisible();
    }),
    show('multi-kebab', async ctx => {
      await ctx.click(
        ctx.page.locator('[role="row"][aria-label="macaron-multi"] button[aria-label="kebab menu"]'),
      );
      await ctx.expect(ctx.page.locator('button[title="http://localhost:19090"]')).toBeVisible();
      // opening a URL leaves the application, so show it by hovering instead of clicking
      await ctx.hover(ctx.page.locator('button[title="http://localhost:19090"]'));
    }),
    show('single-kebab', async ctx => {
      await ctx.page.keyboard.press('Escape');
      await ctx.click(
        ctx.page.locator('[role="row"][aria-label="macaron-single"] button[aria-label="kebab menu"]'),
      );
      await ctx.expect(ctx.page.getByRole('button', { name: 'Open Browser' }).first()).toBeVisible();
    }),
    show('stopped-kebab', async ctx => {
      await ctx.page.keyboard.press('Escape');
      await ctx.click(
        ctx.page.locator('[role="row"][aria-label="macaron-stopped"] button[aria-label="kebab menu"]'),
      );
      await ctx.expect(ctx.page.getByRole('button', { name: 'Restart Container' }).first()).toBeVisible();
      await ctx.expect(ctx.page.getByRole('button', { name: 'Open Browser' })).toHaveCount(0);
    }),
    show('multi-details', async ctx => {
      await ctx.page.keyboard.press('Escape');
      await ctx.click(ctx.page.locator('[role="row"][aria-label="macaron-multi"] [role="cell"]:nth-child(4)'));
      await ctx.expect(ctx.page.locator('[aria-label="Header"] h1')).toContainText('macaron-multi');
    }),
    show('multi-dropdown', async ctx => {
      await ctx.click(ctx.page.locator('[aria-label="Control Actions"] button[aria-label="Open Browser"]'));
      await ctx.expect(ctx.page.locator('button[title="http://localhost:19090"]')).toBeVisible();
      // opening a URL leaves the application, so show it by hovering instead of clicking
      await ctx.hover(ctx.page.locator('button[title="http://localhost:19090"]'));
    }),
    show('single-details', async ctx => {
      await ctx.page.keyboard.press('Escape');
      await ctx.click(ctx.page.locator('nav[aria-label="AppNavigation"] a[aria-label="Containers"]'));
      await ctx.click(ctx.page.locator('[role="row"][aria-label="macaron-single"] [role="cell"]:nth-child(4)'));
      await ctx.expect(ctx.page.locator('[aria-label="Header"] h1')).toContainText('macaron-single');
      await ctx.hover(ctx.page.locator('[aria-label="Control Actions"] button[aria-label="Open Browser"]'));
    }),
    show('stopped-details', async ctx => {
      await ctx.click(ctx.page.locator('nav[aria-label="AppNavigation"] a[aria-label="Containers"]'));
      await ctx.click(ctx.page.locator('[role="row"][aria-label="macaron-stopped"] [role="cell"]:nth-child(4)'));
      await ctx.expect(ctx.page.locator('[aria-label="Header"] h1')).toContainText('macaron-stopped');
      await ctx.expect(
        ctx.page.locator('[aria-label="Control Actions"] button[aria-label="Open Browser"]'),
      ).toBeDisabled();
    }),
  ],
});
