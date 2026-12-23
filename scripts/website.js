import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
const folder = "dist/site/";
mkdirSync(folder, { recursive: true });
for (const file of ["index.html", "styles.css"])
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
writeFileSync(
  folder + "privacy.html",
  home
    .replace(
      /<title>.*?<\/title>/,
      "<title>Quietpost privacy policy · Vibeformance</title>",
    )
    .replace(
      /<main>[\s\S]*?<\/main>/,
      "<main><article>" + policy + "</article></main>",
    ),
);
