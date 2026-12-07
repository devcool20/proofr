import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";

const screenshots = path.resolve("../runtime/screenshots");
async function picture(page: Page, name: string, fullPage = false) {
  await mkdir(screenshots, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(screenshots, `${name}.png`),
    fullPage,
    animations: "disabled",
  });
}
async function demo(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Explore the demo", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "People worth reaching out to",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".founder-select").first()).toBeVisible();
}
async function prepare(page: Page) {
  await demo(page);
  await page
    .locator(".founder-select")
    .filter({ hasText: "Snehanshu Gandhi" })
    .click();
  await page
    .getByRole("button", { name: "Prepare a draft", exact: true })
    .click();
  await expect(page.getByLabel("Email body")).toBeVisible();
}

test.afterEach(async ({ page, request }) => {
  const stored = await page
    .evaluate(() => {
      const ids = [
        localStorage.getItem("proofr.active"),
        localStorage.getItem("proofr.demo"),
        localStorage.getItem("proofr.personal"),
      ];
      try {
        ids.push(
          JSON.parse(sessionStorage.getItem("proofr.wizard") || "{}").profile
            ?.id,
        );
      } catch {
        /* No pending wizard. */
      }
      return {
        ids: [...new Set(ids.filter(Boolean))],
        token: localStorage.getItem("proofr.session"),
      };
    })
    .catch(() => null);
  if (stored?.token)
    for (const id of stored.ids)
      await request.delete(`http://127.0.0.1:8001/api/profiles/${id}`, {
        headers: { "X-Session-Token": stored.token },
      });
});

test("desktop: sourced discovery, separate approval and capture, tracking and export", async ({
  page,
}) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  let sends = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/test-send")) sends++;
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Find a reason/ }),
  ).toBeVisible();
  await picture(page, "01-landing-desktop", true);
  await page
    .getByRole("button", { name: "Explore the demo", exact: true })
    .click();
  await expect(page.locator(".founder-select")).toHaveCount(25);
  await picture(page, "02-discover-desktop");
  await page
    .locator(".founder-select")
    .filter({ hasText: "Snehanshu Gandhi" })
    .click();
  await expect(page.locator(".founder-inspector")).toBeVisible();
  await page.getByText("How relevance is calculated", { exact: true }).click();
  await expect(page.locator(".score-part")).toHaveCount(4);
  const parts = await page.locator(".score-part").allTextContents();
  expect(parts.join(" ")).toContain("15 / 25");
  await page
    .locator(".founder-inspector .source-disclosure")
    .first()
    .locator("summary")
    .click();
  await expect(
    page.locator(".founder-inspector .source-body").first(),
  ).toBeVisible();
  await page.locator(".inspector-scroll").evaluate((element) => {
    element.scrollTop = 0;
  });
  await picture(page, "03-founder-inspector");
  await page.getByRole("button", { name: "Close founder inspector" }).click();
  await expect(page.locator(".founder-inspector")).toHaveCount(0);
  await page
    .locator(".founder-select")
    .filter({ hasText: "Snehanshu Gandhi" })
    .click();
  await page
    .getByRole("button", { name: "Prepare a draft", exact: true })
    .click();
  await expect(page.getByLabel("Email body")).toBeVisible();
  const subject = page.getByLabel("Subject", { exact: true });
  await subject.fill("A thoughtful introduction about document tools");
  await expect(
    page.getByRole("button", { name: "Review message", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator(".editor-metadata")).toContainText("Saved");
  await page
    .getByRole("button", { name: "Show evidence", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Why this draft says this" }),
  ).toBeVisible();
  await picture(page, "04-composer-evidence");
  await page
    .getByRole("button", { name: "Version history", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Version history" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Version 1/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Review message", exact: true })
    .click();
  const review = page.getByRole("dialog", { name: "Review before you test" });
  await expect(review).toBeVisible();
  await expect(
    review.getByRole("button", { name: "Approve version 2" }),
  ).toBeDisabled();
  await picture(page, "05-review-approval");
  await review.getByRole("checkbox").check();
  await review.getByRole("button", { name: "Approve version 2" }).click();
  await expect(review).not.toBeVisible();
  expect(sends).toBe(0);
  await expect(
    page.getByRole("button", { name: "Capture preview", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Capture preview", exact: true })
    .click();
  const result = page.getByRole("dialog", { name: "Preview captured" });
  await expect(result).toBeVisible();
  await expect(
    result.getByText("No email was delivered.", { exact: true }),
  ).toBeVisible();
  expect(sends).toBe(1);
  await result
    .getByRole("button", { name: "View message", exact: true })
    .click();
  await picture(page, "06-capture-result");
  await result
    .getByRole("button", { name: "View outreach", exact: true })
    .click();
  await expect(page.getByLabel("Notes", { exact: true })).toBeVisible();
  await page
    .getByLabel("Notes", { exact: true })
    .fill("Keep this sourced introduction for a future review.");
  await page.getByRole("button", { name: "Save notes", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Outreach notes saved.");
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csv = await downloadEvent;
  const filename = await csv.path();
  expect(await readFile(filename!, "utf8")).toContain(
    "Keep this sourced introduction",
  );
  await page.locator(".outreach-detail-body").evaluate((element) => {
    element.scrollTop = 0;
  });
  await picture(page, "07-outreach-desktop");
  expect(browserErrors).toEqual([]);
});

test("manual onboarding, preference review and persistent background editing", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Build my background", exact: true })
    .first()
    .click();
  await picture(page, "08-onboarding-upload");
  await page
    .getByRole("button", { name: "Enter my background instead" })
    .click();
  await page.locator("#manual-name").fill("Ada Singh");
  await page
    .locator("#manual-project")
    .fill("Built a community application with Python and SQL");
  await page.locator("#manual-skill").fill("Python, SQL and React");
  await page.getByRole("button", { name: "Continue to preferences" }).click();
  await expect(
    page.getByRole("heading", { name: "Where would you like to go?" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Backend engineer", exact: true })
    .click();
  await page.getByRole("button", { name: "SaaS", exact: true }).click();
  await page.getByRole("button", { name: "Bengaluru", exact: true }).click();
  await page
    .getByLabel("What would you like to ask a founder?")
    .fill("How could I contribute to useful software products?");
  await picture(page, "09-preferences");
  await page.getByRole("button", { name: "Review my facts" }).click();
  await expect(
    page.getByRole("heading", { name: "Make sure this sounds like you." }),
  ).toBeVisible();
  await picture(page, "10-fact-review");
  await page
    .getByRole("button", { name: "Confirm background", exact: true })
    .click();
  await expect(page.locator(".founder-select")).toHaveCount(25);
  await page.getByRole("link", { name: "My background", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "My background", exact: true }),
  ).toBeVisible();
  await page.locator('.fact-group[data-category="skill"] > summary').click();
  await page.locator("#fact-2").fill("Python, SQL, React and Docker");
  await page
    .getByRole("button", { name: "Confirm background", exact: true })
    .click();
  await expect(page.locator(".toast")).toContainText("Background confirmed.");
  await page.reload();
  await page.locator('.fact-group[data-category="skill"] > summary').click();
  await expect(page.locator("#fact-2")).toHaveValue(
    "Python, SQL, React and Docker",
  );
  await picture(page, "11-background-desktop");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page
    .getByRole("switch", { name: "Reduce motion", exact: true })
    .click();
  await page
    .getByRole("switch", { name: "Reduce transparency", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-reduce-motion",
    "true",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-reduce-transparency",
    "true",
  );
  await expect(page.locator(".topbar")).toHaveCSS("backdrop-filter", "none");
  await picture(page, "12-settings-desktop");
});

test("unsaved edits survive a cancelled navigation and are discarded only deliberately", async ({
  page,
}) => {
  await prepare(page);
  const original = await page.getByLabel("Email body").inputValue();
  await page.getByLabel("Email body").fill(original + "\nUnsaved local text.");
  await page.getByRole("link", { name: "Discover", exact: true }).click();
  const guard = page.getByRole("dialog", { name: "Keep your changes?" });
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByLabel("Email body")).toHaveValue(
    original + "\nUnsaved local text.",
  );
  await page.getByRole("link", { name: "Discover", exact: true }).click();
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(
    page.getByRole("heading", {
      name: "People worth reaching out to",
      exact: true,
    }),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Email body")).toHaveValue(original);
});

test("mobile inspector, draft review and responsive layouts have no horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await picture(page, "13-landing-mobile", true);
  await page
    .getByRole("button", { name: "Explore the demo", exact: true })
    .click();
  await expect(page.locator(".founder-select").first()).toBeVisible();
  await picture(page, "14-discover-mobile");
  await page
    .locator(".founder-select")
    .filter({ hasText: "Snehanshu Gandhi" })
    .click();
  const inspector = page.getByRole("dialog", {
    name: "Snehanshu Gandhi",
    exact: true,
  });
  await expect(inspector).toBeVisible();
  await picture(page, "15-inspector-mobile");
  await inspector
    .getByRole("button", { name: "Prepare a draft", exact: true })
    .click();
  await expect(page.getByLabel("Email body")).toBeVisible();
  await picture(page, "16-composer-mobile");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Review message", exact: true })
    .click();
  const review = page.getByRole("dialog", { name: "Review before you test" });
  await expect(review).toBeVisible();
  await picture(page, "17-review-mobile");
  await review.getByRole("checkbox").check();
  await review.getByRole("button", { name: "Approve version 1" }).click();
  await expect(
    page.getByRole("button", { name: "Capture preview", exact: true }),
  ).toBeEnabled();
});

test("review states are separate from product frames and obey reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/review?screen=discover&state=loading");
  await expect(page.locator(".review-controls")).toBeVisible();
  await expect(page.getByLabel("Finding relevant founders")).toBeVisible();
  expect(await page.locator(".review-frame .review-controls").count()).toBe(0);
  await page.getByLabel("State", { exact: true }).selectOption("error");
  await expect(page.getByRole("alert")).toContainText("We could not connect.");
  await picture(page, "18-review-states");
  await page.getByLabel("State", { exact: true }).selectOption("normal");
  await page.getByLabel("Screen", { exact: true }).selectOption("components");
  expect(
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .evaluate((element) => getComputedStyle(element).transitionDuration),
  ).toBe("1e-05s");
});

test("founder profiles stay readable on short desktop windows and can be expanded", async ({
  page,
}) => {
  await demo(page);
  const person = page
    .locator(".founder-select")
    .filter({ hasText: "Swaroop Vijayakumar" });
  await person.click();
  await page.getByRole("button", { name: "Expand founder profile" }).click();
  const profile = page.getByRole("dialog", {
    name: "Swaroop Vijayakumar",
    exact: true,
  });
  await expect(profile).toBeVisible();
  await expect(page.locator(".founder-inspector")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(profile).not.toBeVisible();
  await expect(person).toBeFocused();

  // Equivalent CSS viewport to the reported screenshot at increased browser zoom.
  await page.setViewportSize({ width: 1380, height: 654 });
  await person.click();
  await expect(profile).toBeVisible();
  const readingArea = profile.locator(".inspector-scroll");
  const bounds = await readingArea.boundingBox();
  expect(bounds!.height).toBeGreaterThan(360);
  expect(bounds!.width).toBeGreaterThan(560);
  await expect(
    profile.getByRole("heading", { name: "Why this person", exact: true }),
  ).toBeInViewport();
  await expect(
    profile.getByText("Founder at Fieldproxy", { exact: false }),
  ).toBeInViewport();
  await picture(page, "20-founder-profile-short-desktop");
  await profile
    .getByRole("heading", { name: "Background", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    profile.getByRole("heading", { name: "Background", exact: true }),
  ).toBeInViewport();
  await profile
    .getByRole("heading", { name: "Contact research", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    profile.getByRole("heading", { name: "Contact research", exact: true }),
  ).toBeInViewport();
  await expect(
    profile.getByRole("button", { name: "Prepare a draft", exact: true }),
  ).toBeInViewport();
  expect(
    await readingArea.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await profile
      .locator(".dialog-body")
      .evaluate((element) => element.scrollHeight <= element.clientHeight + 1),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(profile).not.toBeVisible();
  await expect(person).toBeFocused();
});

test("draft composer expands without losing edits and uses the full short desktop workspace", async ({
  page,
}) => {
  await prepare(page);
  const subject = page.getByLabel("Subject", { exact: true });
  await subject.fill("My local draft stays open while resizing");
  await page.getByRole("button", { name: "Expand draft composer" }).click();
  await expect(page.locator(".draft-list-panel")).not.toBeVisible();
  await expect(subject).toHaveValue("My local draft stays open while resizing");
  await expect(
    page.getByRole("button", { name: "Review message", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Restore split view" }).click();
  await expect(page.locator(".draft-list-panel")).toBeVisible();
  await expect(subject).toHaveValue("My local draft stays open while resizing");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Review message", exact: true }),
  ).toBeEnabled();
  await page.setViewportSize({ width: 1380, height: 654 });
  await expect(page.locator(".draft-list-panel")).not.toBeVisible();
  const body = page.getByLabel("Email body");
  const bounds = await body.boundingBox();
  expect(bounds!.height).toBeGreaterThan(270);
  expect(bounds!.width).toBeGreaterThan(900);
  await expect(
    page.getByRole("button", { name: "Save changes", exact: true }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Review message", exact: true }),
  ).toBeInViewport();
  await picture(page, "21-draft-short-desktop");
  await page
    .getByRole("button", { name: "Show evidence", exact: true })
    .click();
  expect((await body.boundingBox())!.width).toBeGreaterThan(650);
  await expect(
    page.getByRole("heading", { name: "Why this draft says this" }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Review message", exact: true }),
  ).toBeInViewport();
  expect(
    await page
      .locator(".composer-region")
      .evaluate((element) => element.scrollHeight <= element.clientHeight + 1),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await picture(page, "22-draft-evidence-short-desktop");
  await page
    .getByRole("button", { name: "Review message", exact: true })
    .click();
  const review = page.getByRole("dialog", { name: "Review before you test" });
  await review.getByRole("checkbox").check();
  await review
    .getByRole("button", { name: "Approve version 2", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Capture preview", exact: true }),
  ).toBeInViewport();
  await page
    .getByRole("button", { name: "Capture preview", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Preview captured", exact: true }),
  ).toBeVisible();
});

test("floating navigation and SVG branding stay readable and respect appearance preferences", async ({
  page,
}) => {
  await page.goto("/");
  const nav = page.locator(".landing-nav");
  const brand = nav.locator(".brand-mark");
  await expect
    .poll(() =>
      brand
        .locator("use")
        .first()
        .evaluate(
          (element) =>
            (element as unknown as SVGGraphicsElement).getBBox().width,
        ),
    )
    .toBeGreaterThan(20);
  await expect(nav).toHaveCSS("border-radius", "9999px");
  await expect(nav).toHaveCSS("backdrop-filter", "blur(20px)");
  const navBounds = await nav.boundingBox();
  const heroBounds = await page.locator(".hero").boundingBox();
  expect(navBounds!.x).toBeGreaterThan(16);
  expect(heroBounds!.y).toBeGreaterThanOrEqual(
    navBounds!.y + navBounds!.height,
  );
  await nav.getByRole("link", { name: "How it works", exact: true }).click();
  await expect(nav).toBeInViewport();
  const heading = page.getByRole("heading", {
    name: "A little context goes a long way.",
    exact: true,
  });
  expect((await heading.boundingBox())!.y).toBeGreaterThan(
    (await nav.boundingBox())!.y + (await nav.boundingBox())!.height,
  );
  await picture(page, "25-floating-nav-scrolled");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(nav).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect((await nav.boundingBox())!.x).toBeGreaterThan(10);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(brand.locator(".brand-fold")).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(brand.locator(".brand-ribbon")).toHaveCSS("clip-path", "none");
  await expect(nav).toHaveCSS("animation-name", "none");
  await page.evaluate(() =>
    localStorage.setItem("proofr.reduceTransparency", "true"),
  );
  await page.reload();
  await expect(nav).toHaveCSS("backdrop-filter", "none");
  await expect(nav).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("outreach person details expand, preserve notes across layouts and keep saving visible", async ({
  page,
}) => {
  await prepare(page);
  await page.getByRole("link", { name: "Outreach", exact: true }).click();
  const person = page
    .locator(".outreach-row")
    .filter({ hasText: "Snehanshu Gandhi" });
  await person.click();
  await expect(page.locator(".outreach-inspector")).toBeVisible();
  const notes = page.getByLabel("Notes", { exact: true });
  await notes.fill("Remember the project discussion. Unsaved local notes.");
  await page
    .getByLabel("Outcome reported by you", { exact: true })
    .selectOption("replied");
  await page
    .getByRole("button", { name: "Expand outreach details", exact: true })
    .click();
  const detail = page.getByRole("dialog", {
    name: "Snehanshu Gandhi",
    exact: true,
  });
  await expect(detail).toBeVisible();
  await expect(notes).toHaveValue(
    "Remember the project discussion. Unsaved local notes.",
  );
  await expect(
    page.getByLabel("Outcome reported by you", { exact: true }),
  ).toHaveValue("replied");
  await page.setViewportSize({ width: 1380, height: 654 });
  const readingArea = detail.locator(".outreach-detail-body");
  const bounds = await readingArea.boundingBox();
  expect(bounds!.height).toBeGreaterThan(440);
  expect(bounds!.width).toBeGreaterThan(560);
  await expect(notes).toBeInViewport();
  await expect(
    page.getByLabel("Outcome reported by you", { exact: true }),
  ).toBeInViewport();
  await expect(
    detail.getByRole("button", { name: "Save notes", exact: true }),
  ).toBeInViewport();
  await picture(page, "26-outreach-details-short-desktop");
  await detail.getByRole("button", { name: "Close", exact: true }).click();
  const guard = page.getByRole("dialog", {
    name: "Keep your changes?",
    exact: true,
  });
  await expect(guard).toBeVisible();
  await guard
    .getByRole("button", { name: "Keep editing", exact: true })
    .click();
  await expect(notes).toHaveValue(
    "Remember the project discussion. Unsaved local notes.",
  );
  await detail.getByRole("button", { name: "Save notes", exact: true }).click();
  await expect(detail.locator(".dialog-footer .status")).toHaveText("Saved");
  await expect(
    detail.getByRole("button", { name: "Save notes", exact: true }),
  ).toBeDisabled();
  await detail
    .getByRole("heading", { name: "Activity", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    detail.getByRole("heading", { name: "Activity", exact: true }),
  ).toBeInViewport();
  await expect(
    detail.getByRole("button", { name: "Save notes", exact: true }),
  ).toBeInViewport();
  expect(
    await detail
      .locator(".dialog-body")
      .evaluate((element) => element.scrollHeight <= element.clientHeight + 1),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(detail).not.toBeVisible();
  await expect(person).toBeFocused();
  await person.click();
  await expect(detail).toBeVisible();
  await notes.fill(
    "Updated notes survive automatic desktop and mobile resizing.",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator(".outreach-inspector")).toBeVisible();
  await expect(notes).toHaveValue(
    "Updated notes survive automatic desktop and mobile resizing.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detail).toBeVisible();
  await expect(notes).toHaveValue(
    "Updated notes survive automatic desktop and mobile resizing.",
  );
  await expect(
    detail.getByRole("button", { name: "Save notes", exact: true }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await detail.getByRole("button", { name: "Save notes", exact: true }).click();
  await expect(detail.locator(".dialog-footer .status")).toHaveText("Saved");
  await expect(
    detail.getByRole("button", { name: "Save notes", exact: true }),
  ).toBeDisabled();
  await page.reload();
  await expect(notes).toHaveValue(
    "Updated notes survive automatic desktop and mobile resizing.",
  );
  await expect(
    page.getByLabel("Outcome reported by you", { exact: true }),
  ).toHaveValue("replied");
  await picture(page, "27-outreach-details-mobile");
});

test("capsule navigation and panel controls stay consistent across screens and viewport sizes", async ({
  page,
}) => {
  await demo(page);
  const toolbar = page.locator(".topbar");
  await expect(toolbar).toHaveCSS("border-radius", "9999px");
  await expect(toolbar).toHaveCSS("backdrop-filter", "blur(20px)");
  const collapse = page.getByRole("button", {
    name: "Collapse navigation",
    exact: true,
  });
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await expect(collapse.locator("svg")).toHaveClass(/lucide-panel-left-close/);
  expect(
    (await collapse.boundingBox())!.x - (await toolbar.boundingBox())!.x,
  ).toBeLessThan(18);
  await picture(page, "28-unified-discover-navigation");
  await collapse.click();
  const expand = page.getByRole("button", {
    name: "Expand navigation",
    exact: true,
  });
  await expect(expand.locator("svg")).toHaveClass(/lucide-panel-left-open/);
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".sidebar")).toHaveCSS("width", "76px");
  for (const screen of ["Drafts", "Outreach", "My background", "Settings"]) {
    await page.getByRole("link", { name: screen, exact: true }).click();
    await expect(toolbar).toHaveCSS("border-radius", "9999px");
    await expect(expand).toBeVisible();
    await expect(page.locator(".workspace > .page-lines")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await expect(page.locator(".page-lines")).toHaveCSS(
      "pointer-events",
      "none",
    );
    expect(
      (await page.locator("#main-content").boundingBox())!.y,
    ).toBeGreaterThanOrEqual(
      (await toolbar.boundingBox())!.y + (await toolbar.boundingBox())!.height,
    );
  }
  await expand.click();
  await page.reload();
  await expect(collapse).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveCSS("width", "224px");
  await page.setViewportSize({ width: 1200, height: 850 });
  await expect(page.locator(".sidebar")).toHaveCSS("width", "190px");
  await collapse.click();
  await expect(page.locator(".sidebar")).toHaveCSS("width", "76px");
  await expand.click();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(collapse).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveCSS("width", "224px");
  await collapse.click();
  await expect(page.locator(".sidebar")).toHaveCSS("width", "76px");
  await page
    .getByRole("switch", { name: "Reduce transparency", exact: true })
    .click();
  await expect(toolbar).toHaveCSS("backdrop-filter", "none");
  await page.setViewportSize({ width: 390, height: 844 });
  const dock = page.getByRole("navigation", {
    name: "Mobile navigation",
    exact: true,
  });
  await expect(dock).toHaveCSS("border-radius", "9999px");
  await expect(dock).toHaveCSS("backdrop-filter", "none");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await picture(page, "29-unified-settings-mobile");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/onboarding/background");
  await expect(
    page.getByRole("heading", {
      name: "Start with what you know.",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".onboarding-nav")).toHaveCSS(
    "border-radius",
    "9999px",
  );
  await picture(page, "30-unified-onboarding-navigation");
  await page.goto("/review");
  await expect(
    page.getByRole("heading", { name: "Interface review", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".review-board-header")).toHaveCSS(
    "border-radius",
    "9999px",
  );
  await expect(page.locator(".review-frame-toolbar")).toHaveCSS(
    "border-radius",
    "9999px",
  );
  await picture(page, "31-unified-review-navigation");
});

test("uploaded resume has grouped review, consolidated founder reasons and a substantive draft", async ({
  page,
}) => {
  const lines = [
    "Alex Kumar",
    "Education",
    "B.Tech in Computer Science at Example University",
    "Experience",
    "Backend Engineer, Example Labs",
    "May 2026 - July 2026",
    "• Contributed to 10 pull requests in a PostgreSQL search engine, working across",
    "MPP execution.",
    "• Improved database reliability and regression coverage through parallel worker statistics and",
    "testing.",
    "Projects",
    "MicroManus Live | GitHub",
    "• Built a document search tool with Python, SQL and React for a student community.",
    "Skills",
    "Python, SQL, React, Cloudflare",
  ];
  const cv = Buffer.from(
    execFileSync(
      "uv",
      [
        "run",
        "python",
        "-c",
        "import sys,json,io,base64; from docx import Document; d=Document(); [d.add_paragraph(line) for line in json.load(sys.stdin.buffer)]; b=io.BytesIO(); d.save(b); print(base64.b64encode(b.getvalue()).decode())",
      ],
      {
        cwd: path.resolve(".."),
        input: JSON.stringify(lines),
        maxBuffer: 1024 * 1024,
      },
    )
      .toString()
      .trim(),
    "base64",
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Build my background", exact: true })
    .first()
    .click();
  await page.getByLabel("Upload your CV", { exact: true }).setInputFiles({
    name: "synthetic-resume.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: cv,
  });
  await expect(
    page.getByRole("heading", {
      name: "Where would you like to go?",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Backend engineer", exact: true })
    .click();
  await page.getByRole("button", { name: "Education", exact: true }).click();
  await page.getByRole("button", { name: "Bengaluru", exact: true }).click();
  await page
    .getByRole("button", { name: "Review my facts", exact: true })
    .click();
  await expect(page.locator(".fact-group")).toHaveCount(6);
  await expect(page.locator(".fact-group[open]")).toHaveCount(1);
  await expect(page.getByText("From your CV", { exact: true })).toHaveCount(0);
  await picture(page, "32-resume-category-review");
  const experience = page.locator('.fact-group[data-category="employment"]');
  await experience.locator(":scope > summary").click();
  await expect(experience.locator("textarea")).toHaveCount(3);
  const values = await experience
    .locator("textarea")
    .evaluateAll((elements) =>
      elements.map((element) => (element as HTMLTextAreaElement).value),
    );
  expect(values.join(" ")).toContain("across MPP execution.");
  expect(values.join(" ")).toContain("statistics and testing.");
  expect(values).not.toContain("MPP execution.");
  await experience.locator(".fact-sources > summary").click();
  await expect(experience.locator(".fact-sources blockquote")).toHaveCount(3);
  await picture(page, "33-resume-experience-review");
  await experience.locator(":scope > summary").click();
  const projects = page.locator('.fact-group[data-category="project"]');
  await projects.locator(":scope > summary").click();
  expect(await projects.locator("input").inputValue()).toBe("MicroManus");
  expect(await projects.locator("textarea").inputValue()).toContain(
    "Built a document search tool",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page
    .getByRole("button", { name: "Confirm background", exact: true })
    .click();
  await expect(page.locator(".founder-select")).toHaveCount(25);
  await page.setViewportSize({ width: 1380, height: 654 });
  await page
    .locator(".founder-select")
    .filter({ hasText: "Swapnil Daga" })
    .click();
  const founder = page.getByRole("dialog", {
    name: "Swapnil Daga",
    exact: true,
  });
  await expect(
    founder
      .locator(".match-reason .connection-label")
      .filter({ hasText: /^Product relevance$/ }),
  ).toHaveCount(1);
  await expect(founder.locator(".match-reason")).toHaveCount(3);
  await expect(
    founder.getByText(
      "Your API, data and interface experience could be relevant to this Education product.",
      { exact: true },
    ),
  ).toBeVisible();
  await picture(page, "34-consolidated-founder-relevance");
  await founder
    .getByRole("button", { name: "Prepare a draft", exact: true })
    .click();
  const body = await page.getByLabel("Email body").inputValue();
  expect(body).toContain(
    "I built a document search tool with Python, SQL and React",
  );
  expect(body).not.toContain("A little about my background");
  expect(body).not.toContain("your work:");
  await expect(page.locator(".composer-focus-person")).toContainText(
    "Draft for Swapnil Daga",
  );
  expect(
    (await page.locator(".composer-focus-person").boundingBox())!.x,
  ).toBeLessThan((await page.getByLabel("Email body").boundingBox())!.x + 260);
  await picture(page, "35-substantive-draft");
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
});

test("legacy project fragments become two editable fields per project and survive edits", async ({
  page,
  request,
}) => {
  const token = (await (await request.post("/api/sessions")).json()).token;
  const values = [
    "MicroManus Live | GitHub",
    "• Self-hosted research assistant that compiles structured reports.",
    "• Built a Python API with SQL storage and token billing.",
    "CaseVault Live | GitHub",
    "• Built an interactive case timeline in React.",
    "• Added search filters and relationship views.",
  ];
  const profile = await (
    await request.post("/api/profiles/manual", {
      headers: { "X-Session-Token": token },
      data: {
        facts: [
          { category: "name", value: "Alex Kumar", evidence: "Alex Kumar" },
          ...values.map((value) => ({
            category: "project",
            value,
            evidence: value,
          })),
        ],
      },
    })
  ).json();
  await page.addInitScript(
    ({ token, profile }) => {
      localStorage.setItem("proofr.session", token);
      sessionStorage.setItem(
        "proofr.wizard",
        JSON.stringify({
          profile,
          preferences: {
            target_roles: [],
            sectors: [],
            locations: [],
            outreach_goal: "",
          },
        }),
      );
    },
    { token, profile },
  );
  await page.goto("/onboarding/review");
  const projects = page.locator('.fact-group[data-category="project"]');
  await projects.locator(":scope > summary").click();
  await expect(projects.locator(".count")).toHaveText("2");
  await expect(projects.locator(".fact-preview")).toHaveText(
    "MicroManus \u00b7 CaseVault",
  );
  await expect(projects.locator(".project-card")).toHaveCount(2);
  const micro = projects.locator(".project-card").nth(0);
  const caseVault = projects.locator(".project-card").nth(1);
  await expect(micro.getByLabel("Project name", { exact: true })).toHaveValue(
    "MicroManus",
  );
  await expect(
    caseVault.getByLabel("Project name", { exact: true }),
  ).toHaveValue("CaseVault");
  expect(
    await micro.getByLabel("Project details", { exact: true }).inputValue(),
  ).toBe(values.slice(1, 3).join("\n"));
  expect(
    await caseVault.getByLabel("Project details", { exact: true }).inputValue(),
  ).toBe(values.slice(4).join("\n"));
  await expect(projects.locator("input, textarea")).toHaveCount(4);
  await micro.screenshot({
    path: path.join(screenshots, "38-project-card.png"),
    animations: "disabled",
  });
  await expect(projects.getByText(/^Project \d+$/)).toHaveCount(0);
  await projects.locator(".fact-sources > summary").click();
  await expect(projects.locator("blockquote").first()).toHaveText(
    "MicroManus Live | GitHub",
  );
  await picture(page, "36-two-fields-per-project");
  const name = micro.getByLabel("Project name", { exact: true });
  await name.press("End");
  await name.pressSequentially(" Studio");
  await expect(name).toHaveValue("MicroManus Studio");
  const details = micro.getByLabel("Project details", { exact: true });
  await details.press("Control+End");
  await details.press("Enter");
  await details.pressSequentially("• Added regression checks.");
  const updatedDetails =
    values.slice(1, 3).join("\n") +
    "\n• Added regression checks.\n• " +
    "Verified search behavior and report exports. ".repeat(25).trim();
  await details.fill(updatedDetails);
  await expect(details).toHaveValue(updatedDetails);
  await expect(projects.locator(".project-card")).toHaveCount(2);
  await page.getByLabel("Fact type", { exact: true }).selectOption("project");
  await page.getByRole("button", { name: "Add a detail", exact: true }).click();
  await expect(projects.locator(".project-card")).toHaveCount(3);
  const added = projects.locator(".project-card").nth(2);
  await added.getByLabel("Project name", { exact: true }).fill("Go Live");
  await added
    .getByLabel("Project details", { exact: true })
    .fill("• Built a small streaming dashboard with React.");
  await caseVault
    .getByRole("button", { name: "Remove CaseVault", exact: true })
    .click();
  await expect(projects.locator(".project-card")).toHaveCount(2);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page
    .getByRole("button", { name: "Confirm background", exact: true })
    .click();
  await expect(page.locator(".founder-select")).toHaveCount(25);
  await page.getByRole("link", { name: "My background", exact: true }).click();
  await page.reload();
  await projects.locator(":scope > summary").click();
  await expect(projects.locator(".project-card")).toHaveCount(2);
  await expect(
    projects
      .locator(".project-card")
      .first()
      .getByLabel("Project name", { exact: true }),
  ).toHaveValue("MicroManus Studio");
  await expect(
    projects
      .locator(".project-card")
      .last()
      .getByLabel("Project name", { exact: true }),
  ).toHaveValue("Go Live");
  const restored = await projects
    .locator(".project-card")
    .first()
    .getByLabel("Project details", { exact: true })
    .inputValue();
  expect(restored.replace(/\s+/g, " ")).toBe(
    updatedDetails.replace(/\s+/g, " "),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await projects.locator(".project-card").first().scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await picture(page, "37-project-details-mobile");
});

test("accessibility checks on landing, discovery and settings", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const landing = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(landing.violations).toEqual([]);
  await page
    .getByRole("button", { name: "Explore the demo", exact: true })
    .click();
  await expect(page.locator(".founder-select").first()).toBeVisible();
  const discover = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(discover.violations).toEqual([]);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const settings = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(settings.violations).toEqual([]);
});

test("tablet discovery supports dismiss, restore and keyboard inspector closing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await demo(page);
  await page
    .getByRole("button", { name: "Options for Snehanshu Gandhi" })
    .click();
  await page.getByRole("menuitem", { name: "Dismiss person" }).click();
  await expect(page.locator(".founder-select")).toHaveCount(24);
  await page.getByRole("button", { name: /Dismissed/ }).click();
  await expect(page.locator(".founder-select")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Options for Snehanshu Gandhi" })
    .click();
  await page.getByRole("menuitem", { name: "Restore person" }).click();
  await expect(
    page.getByRole("heading", { name: "No dismissed people here" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Back to Discover", exact: true })
    .click();
  const person = page
    .locator(".founder-select")
    .filter({ hasText: "Snehanshu Gandhi" });
  await person.click();
  await expect(
    page.getByRole("dialog", { name: "Snehanshu Gandhi", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(person).toBeFocused();
  await picture(page, "19-discover-tablet");
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  for (const name of ["Drafts", "Outreach", "My background", "Settings"]) {
    await page.getByRole("link", { name, exact: true }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("concurrent background and draft edits preserve local work until reviewed reload", async ({
  page,
}) => {
  await prepare(page);
  const stored = await page.evaluate(() => ({
    id: localStorage.getItem("proofr.active"),
    token: localStorage.getItem("proofr.session")!,
  }));
  const headers = { "X-Session-Token": stored.token };
  const draftPath = `/api/drafts/${page.url().split("/drafts/")[1]}`;
  const draft = await (await page.request.get(draftPath, { headers })).json();
  await page
    .getByLabel("Subject", { exact: true })
    .fill("My local unsaved subject");
  expect(
    (
      await page.request.put(draftPath, {
        headers,
        data: {
          expected_version: draft.version,
          subject: "Subject saved in another tab",
          body: draft.body,
        },
      })
    ).ok(),
  ).toBe(true);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByText("Another saved version is available", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "My local unsaved subject",
  );
  await page
    .getByRole("button", { name: "Load saved version", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Load the saved version?" })
    .getByRole("button", { name: "Load saved version", exact: true })
    .click();
  await expect(page.getByLabel("Subject", { exact: true })).toHaveValue(
    "Subject saved in another tab",
  );
  await page.getByRole("link", { name: "My background", exact: true }).click();
  const profilePath = `/api/profiles/${stored.id}`;
  const profile = await (
    await page.request.get(profilePath, { headers })
  ).json();
  await page.locator("#fact-0").fill("Alex local edit");
  const facts = profile.facts.map(
    (fact: { category: string; value: string }) => ({
      ...fact,
      value: fact.category === "name" ? "Alex saved elsewhere" : fact.value,
    }),
  );
  expect(
    (
      await page.request.put(profilePath + "/confirm", {
        headers,
        data: {
          expected_revision: profile.revision,
          facts,
          preferences: profile.preferences,
        },
      })
    ).ok(),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Confirm background", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Load saved background", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#fact-0")).toHaveValue("Alex local edit");
  await page
    .getByRole("button", { name: "Load saved background", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Load the saved background?" })
    .getByRole("button", { name: "Load saved background", exact: true })
    .click();
  await expect(page.locator("#fact-0")).toHaveValue("Alex saved elsewhere");
});
