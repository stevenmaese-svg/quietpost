// Build only the static, public Quietpost routes. Never copy deployment state.
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
const folder = "dist/site/quietpost/";
rmSync("dist/site", { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
for (const file of [
  "index.html",
  "styles.css",
  "dm-sans.woff2",
  "FONT-LICENSE.txt",
])
  copyFileSync("website/" + file, folder + file);
copyFileSync("extension/icon.png", folder + "icon.png");
const home = readFileSync(folder + "index.html", "utf8");
const policy = readFileSync("PRIVACY.md", "utf8")
  .trim()
  .split(/\n\n+/)
  .map((block) => {
    const tag = block.startsWith("## ")
      ? "h2"
      : block.startsWith("# ")
        ? "h1"
        : "p";
    const text = block
      .replace(/^##? /, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\((https:\/\/[^\s\)"]+)\)/g, '<a href="$2">$1</a>');
    return "<" + tag + ">" + text + "</" + tag + ">";
  })
  .join("\n");
function page(path, title, description, html) {
  mkdirSync(folder + path, { recursive: true });
  writeFileSync(
    folder + path + "/index.html",
    home
      .replace(
        /<title>.*?<\/title>/,
        "<title>" + title + " · Vibeformance</title>",
      )
      .replace(
        /<meta name="description".*?>/,
        '<meta name="description" content="' + description + '">',
      )
      .replace(
        'href="https://vibeformance.com/quietpost/"',
        'href="https://vibeformance.com/quietpost/' + path + '/"',
      )
      .replace(
        /<main id="main">[\s\S]*?<\/main>/,
        '<main id="main">' + html + "</main>",
      ),
  );
}
page(
  "privacy",
  "Quietpost privacy policy",
  "How Quietpost handles Gmail metadata, tracking events, retention, exclusions and deletion.",
  "<article>" + policy + "</article>",
);
page(
  "setup",
  "Set up Quietpost for Gmail",
  "Deploy the self-hosted tracker, pair Chrome with your Worker and choose whether to enable Gmail sync.",
  readFileSync("website/setup.html", "utf8"),
);
copyFileSync("website/headers.txt", "dist/site/_headers");
