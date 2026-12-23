import esbuild from "esbuild";
import { readFile } from "node:fs/promises";

// What's new shows the last versions only: the whole CHANGELOG.md is on GitHub, and every older section would
// make main.js bigger for every user.
const KEEP_RELEASES = 8;
const recentChangelog = {
  name: "recent-changelog",
  setup(build) {
    build.onLoad({ filter: /CHANGELOG\.md$/ }, async (args) => {
      const text = await readFile(args.path, "utf8");
      const parts = text.split(/^(?=## )/m);
      return { contents: parts.slice(0, KEEP_RELEASES + 1).join(""), loader: "text" };
    });
  },
};

const prod = process.argv[2] === "production";

const ctx = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  // Smaller and quicker to load: spaces and comments go, names stay, so an error still says where it happened.
  minifyWhitespace: prod,
  minifySyntax: prod,
  outfile: "main.js",
  // CHANGELOG.md goes into main.js as text, for the "What's new" tab.
  loader: { ".md": "text" },
  plugins: [recentChangelog],
});

if (prod) {
  await ctx.rebuild();
  process.exit(0);
} else {
  await ctx.watch();
}
