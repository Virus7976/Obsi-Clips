// Bundles the tuner with the plugin's own AI code. Run from the repo root.
import esbuild from "esbuild";
await esbuild.build({
	entryPoints: ["tools/tune/tune.ts"],
	bundle: true,
	platform: "node",
	format: "esm",
	outfile: "tools/tune/out/tune.mjs",
	alias: { obsidian: "./tools/tune/obsidian-shim.ts" },
	logLevel: "warning",
});
