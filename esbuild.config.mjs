import esbuild from "esbuild";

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
});

if (prod) {
  await ctx.rebuild();
  process.exit(0);
} else {
  await ctx.watch();
}
