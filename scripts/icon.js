// Render the toolbar glyph using the extension's brand colors.
import { chromium } from "playwright";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 128, height: 128 } });
  await page.setContent(`<!doctype html><body style="margin:0">
    <svg class="qp-launch" width="128" height="128" viewBox="0 0 128 128">
      <rect width="128" height="128" rx="28" fill="var(--qp-blue)"/>
      <path d="M26 39h76v52H26z M26 40l38 29 38-29" fill="none"
        stroke="white" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="96" cy="89" r="17" fill="#a2e3ff" stroke="var(--qp-blue)" stroke-width="6"/>
    </svg>`);
  await page.addStyleTag({ path: "extension/theme.css" });
  await page.screenshot({ path: "extension/icon.png", omitBackground: true });
} finally {
  await browser.close();
}
