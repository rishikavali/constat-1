import { mkdir, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { builtinModules } from "node:module";
import { build } from "esbuild";

const mobile = fileURLToPath(new URL("../", import.meta.url));
const hosting = new URL("../dist/hosting/supabase/", import.meta.url);
const functions = new URL("functions/constat-mobile/", hosting);
await mkdir(functions, { recursive: true });
await copyFile(new URL("../hosting/supabase/config.toml", import.meta.url), new URL("config.toml", hosting));

const builtins = new Set(builtinModules);
const result = await build({
  absWorkingDir: mobile,
  entryPoints: ["server/edge.ts"],
  outfile: fileURLToPath(new URL("index.ts", functions)),
  tsconfig: "server/tsconfig.json",
  bundle: true,
  format: "esm",
  platform: "node",
  mainFields: ["module", "main"],
  target: "es2023",
  inject: ["scripts/edge-node-globals.mjs"],
  plugins: [{
    name: "explicit-node-builtins",
    setup(builder) {
      builder.onResolve({ filter: /^[^./][^:]*$/ }, args => builtins.has(args.path)
        ? { path: "node:" + args.path, external: true } : undefined);
    },
  }],
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  minifyWhitespace: true,
  minifySyntax: true,
  legalComments: "inline",
  metafile: true,
});

const inputs = Object.keys(result.metafile.inputs);
if (inputs.some(path => /(?:^|\/)server\/(?:local-fixture|native-qa|node-api|sessions)\.ts$/.test(path))) {
  throw new Error("A local-only module entered the hosted mobile bundle.");
}
console.log(fileURLToPath(hosting));
