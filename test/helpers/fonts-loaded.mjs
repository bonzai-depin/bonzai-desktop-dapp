// The fonts a test page loads, waited for up to a bound. An icon drawn before the icon font arrives is its ligature
// word ("chevron_right"), as wide as a phrase: it spills out of its button and widens the row around it, which a
// layout check reads as overflow, and a picture shows as a broken control. Under load Vite can take seconds to serve
// the font, so the wait is bounded, and a font still loading at its end is named rather than the test running into
// its own timeout.
export async function waitForFonts(page, limit = 20000) {
  const loading = await page.evaluate((limit) => Promise.race([
    document.fonts.ready.then(() => []),
    new Promise((resolve) => setTimeout(() => {
      const families = [...document.fonts].filter((font) => font.status === 'loading').map((font) => font.family);
      resolve(families.length ? families : ['document.fonts.ready never settled']);
    }, limit)),
  ]), limit);
  if (loading.length) throw new Error(`fonts still loading after ${limit / 1000} s: ${loading.join(', ')}`);
}
