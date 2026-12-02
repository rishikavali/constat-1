// Node packages can reference these as globals. The hosted Deno runtime exposes them via node: imports.
export { Buffer } from "node:buffer";
export { default as process } from "node:process";
export { clearImmediate, setImmediate } from "node:timers";
