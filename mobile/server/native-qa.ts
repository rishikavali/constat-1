import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { shiftDay, displayDate } from "@/lib/format";
import staging from "../staging.json";
import { createMobileApi } from "./node-api";
import { localStack, saveFixtureAttendance } from "./local-fixture";
import { billPdf } from "./qa-document";
import { makeRecordingFixture } from "./recording-fixture";
import { MobileSessions } from "./sessions";

type Platform = "android" | "ios";
type Fixture = Awaited<ReturnType<typeof makeRecordingFixture>>;
const mobile = resolve(__dirname, "..");
const qaHome = process.env.CONSTAT_NATIVE_QA_HOME ?? "/private/tmp/constat-native-qa";
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(qaHome, "tools/sdk");
const avdName = "ConStat_Native_QA";
const simulatorName = process.env.CONSTAT_QA_SIMULATOR ?? "ConStat Native QA";
const avdHome = process.env.CONSTAT_QA_AVD_HOME ?? join(qaHome, "avd");
const java = process.env.JAVA_HOME ?? join(qaHome, "tools/jdk/Contents/Home");
const maestro = process.env.CONSTAT_MAESTRO_BIN ??
  (existsSync(join(qaHome, "tools/maestro/bin/maestro")) ? join(qaHome, "tools/maestro/bin/maestro") : "maestro");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  JAVA_HOME: java,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
  ANDROID_AVD_HOME: avdHome,
  PATH: [join(java, "bin"), join(sdk, "platform-tools"), join(sdk, "emulator"), process.env.PATH].join(":"),
  MAESTRO_CLI_NO_ANALYTICS: "true",
  MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
};
const axe = process.env.CONSTAT_AXE_BIN ?? join(qaHome, "tools/axe/axe");
const adb = join(sdk, "platform-tools/adb");
const emulator = join(sdk, "emulator/emulator");
const xcrun = "/usr/bin/xcrun";
const appIds = { android: "host.exp.exponent", ios: "host.exp.Exponent" };
const args = process.argv.slice(2);
const platformArg = args.indexOf("--platform");
const platform = (platformArg < 0 ? "android" : args[platformArg + 1]) as Platform;
const doctor = args.includes("--doctor");
const smoke = args.includes("--smoke");
const standaloneArg = args.indexOf("--standalone");
const standalone = standaloneArg < 0 ? undefined : resolve(args[standaloneArg + 1] ?? "");
const selectedCases = args.flatMap((arg, index) => arg === "--case" ? [args[index + 1] ?? ""] : []);
const everyday = selectedCases.includes("everyday");
const recovery = selectedCases.includes("draft-recovery");
const draftMedia = selectedCases.includes("draft-media");
const draftAccess = selectedCases.includes("draft-access");
const draftMachineryAccess = selectedCases.includes("draft-machinery-access");
const dailyFlows = ["configured-attendance", "materials", "work-and-stores", "issues-and-diary", "custom-activity", "standard-attendance"];
const formCases = ["form-validation", "form-repeat", "form-date", "form-context"];
const recordingCases = ["recording", ...formCases, "retry", "roles", "everyday", ...dailyFlows,
  "material-receipt", "attendance-conflict", "attendance-retry", "draft-recovery", "draft-media", "draft-access", "draft-machinery-access", platform + "-attachment"];
const shouldRun = (name: string) => !smoke && (!selectedCases.length || selectedCases.includes(name));
const metroPort = Number(process.env.CONSTAT_QA_METRO_PORT ?? 8097);
const flowDir = join(mobile, "qa/flows");

function command(bin: string, args: string[], { stdio = "pipe", timeout = 60_000 } = {}) {
  try {
    return execFileSync(bin, args, {
      cwd: mobile, env, encoding: "utf8", stdio: stdio === "inherit" ? "inherit" : ["ignore", "pipe", "pipe"],
      timeout, maxBuffer: 25 * 1024 * 1024,
    })?.trim() ?? "";
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { stderr?: string };
    if (activeRun && failure.stderr?.trim()) appendFileSync(join(activeRun, "commands.log"),
      bin + " " + args.join(" ") + "\n" + failure.stderr + "\n", { mode: 0o600 });
    throw error;
  }
}

function tryCommand(bin: string, args: string[]) {
  try { return command(bin, args); } catch { return undefined; }
}

async function waitFor(label: string, check: () => unknown | Promise<unknown>, timeout = 120_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (interrupted) throw new Error("Native QA interrupted.");
    try { if (await check()) return; } catch { /* A booting device or service may transiently fail. */ }
    await pause(750);
  }
  throw new Error(label + " did not become ready. See the run logs.");
}

type Cleanup = () => void | Promise<void>;
const cleanups: Cleanup[] = [];
let activeRun = "";
let activeProcess: ChildProcess | undefined;
let interrupted = false;

function trackProcess(child: ChildProcess) {
  cleanups.push(async () => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    try { process.kill(-child.pid, "SIGTERM"); } catch { return; }
    for (let attempt = 0; attempt < 20 && child.exitCode === null && child.signalCode === null; attempt++) await pause(150);
    if (child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { /* The process exited. */ }
    }
  });
  return child;
}

function background(bin: string, args: string[], log: string, extra = {}) {
  const fd = openSync(log, "a", 0o600);
  try {
    const child = spawn(bin, args, { cwd: mobile, env: { ...env, ...extra }, stdio: ["ignore", fd, fd], detached: true });
    child.on("error", error => console.error(dirname(log), error.message));
    return trackProcess(child);
  } finally { closeSync(fd); }
}

function lockRunner() {
  const lock = join(qaHome, "native-run.lock");
  mkdirSync(qaHome, { recursive: true });
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const pid = Number(readFileSync(lock, "utf8"));
    if (Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code === "ESRCH") {
          rmSync(lock);
          return lockRunner();
        }
        throw cause;
      }
    }
    throw new Error("A native QA run already owns " + lock + ".");
  }
  cleanups.push(() => rmSync(lock, { force: true }));
}

async function requireTools() {
  if (platform !== "android" && platform !== "ios") throw new Error("Choose --platform android or --platform ios.");
  if (!Number.isInteger(metroPort) || metroPort < 1024 || metroPort > 65535) throw new Error("Set CONSTAT_QA_METRO_PORT to a port from 1024 to 65535.");
  if (selectedCases.length && (smoke || selectedCases.some(name => !recordingCases.includes(name)))) {
    throw new Error("Choose an available --case (" + recordingCases.join(", ") + ") without --smoke.");
  }
  if (platform === "ios") {
    const installed = "/Applications/Xcode.app/Contents/Developer";
    if (existsSync(installed) && !env.DEVELOPER_DIR) env.DEVELOPER_DIR = installed;
    if (!tryCommand(xcrun, ["--find", "simctl"])) {
      throw new Error("Install Xcode from the Mac App Store and open it once to complete Apple’s first-run prompts.");
    }
    if (tryCommand("/usr/bin/xcodebuild", ["-checkFirstLaunchStatus"]) === undefined) {
      throw new Error("Open Xcode once and finish its first-run or licence prompts.");
    }
  } else {
    if (!existsSync(adb) || !existsSync(emulator)) throw new Error("Android platform-tools and the emulator are required at " + sdk);
    if (!command(emulator, ["-list-avds"]).split(/\r?\n/).includes(avdName)) {
      throw new Error("The dedicated " + avdName + " AVD is required. See mobile/README.md.");
    }
  }
  if ((selectedCases.includes("ios-attachment") || draftMedia && platform === "ios" || (standalone && platform === "ios")) && !existsSync(axe)) {
    throw new Error("iOS Files testing needs AXe. Set CONSTAT_AXE_BIN or use the native QA tools directory.");
  }
  if (!existsSync(join(java, "bin/java"))) throw new Error("Set JAVA_HOME to Java 17 or newer.");
  console.log("Maestro " + command(maestro, ["--version"]) + " · " + platform);
}

async function waitHttp(url: string, headers?: Record<string, string>) {
  return fetch(url, { headers, signal: AbortSignal.timeout(1500) }).then(result => result.ok).catch(() => false);
}

async function qaStack() {
  const workdir = process.env.MOBILE_QA_STACK_DIR ?? "/private/tmp/constat-access-db";
  const config = join(workdir, "supabase/config.toml");
  if (!existsSync(config)) throw new Error("Set MOBILE_QA_STACK_DIR to the existing local fixture database.");
  process.env.MOBILE_QA_STACK_DIR = workdir;
  let stack;
  try {
    stack = localStack();
    console.log("Reusing the local Supabase stack.");
  } catch {
    const project = /^project_id\s*=\s*"([a-zA-Z0-9_-]+)"/m.exec(readFileSync(config, "utf8"))?.[1];
    if (!project || workdir === resolve(mobile, "..")) throw new Error("Select the isolated Supabase workdir before starting a database.");
    if (tryCommand("docker", ["inspect", "-f", "{{.State.Running}}", "supabase_db_" + project]) === "true") {
      await waitFor("The existing Supabase stack", () => Boolean(localStack()), 45_000);
    } else {
      console.log("Starting the local Supabase stack and keeping its existing volumes.");
      try {
        command("supabase", ["start", "--workdir", workdir], { timeout: 360_000 });
      } catch (error) {
        const stderr = (error as NodeJS.ErrnoException & { stderr?: string }).stderr;
        if (typeof stderr === "string") writeFileSync(join(activeRun, "supabase-start.stderr.log"), stderr, { mode: 0o600 });
        throw new Error("Supabase could not start in the selected local project.");
      }
      cleanups.push(() => { command("supabase", ["stop", "--project-id", project, "--workdir", workdir]); });
    }
    stack = localStack();
  }
  await waitFor("Local Supabase Auth", () => waitHttp(stack.supabaseUrl + "/auth/v1/health", { apikey: stack.publishableKey }), 90_000);
  return stack;
}

async function androidDevice() {
  const devices = command(adb, ["devices"]).split(/\r?\n/).flatMap(line => /^emulator-\d+(?=\s+device)/.exec(line)?.[0] ?? []);
  let serial = devices.find(id => tryCommand(adb, ["-s", id, "emu", "avd", "name"])?.split(/\r?\n/)[0] === avdName);
  if (!serial) {
    const port = 5562;
    serial = "emulator-" + port;
    if (command(adb, ["devices"]).includes(serial)) throw new Error(serial + " already belongs to another Android device.");
    const child = background(emulator, ["-avd", avdName, "-port", String(port), "-no-window", "-no-audio",
      "-no-boot-anim", "-no-snapshot-save", "-cores", "2", "-memory", "2048", "-gpu", "auto"], join(activeRun, "emulator.log"));
    await waitFor("The Android emulator", () => child.exitCode === null && tryCommand(adb, ["-s", serial!, "get-state"]) === "device", 180_000);
  } else console.log("Reusing " + avdName + ".");
  const call = (args: string[], timeout = 60_000) => command(adb, ["-s", serial!, ...args], { timeout });
  await waitFor("Android boot", () => call(["shell", "getprop", "sys.boot_completed"], 5000) === "1", 180_000);
  call(["shell", "wm", "dismiss-keyguard"]);
  call(["shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1"]);
  return {
    id: serial,
    call,
    reverse: (port: number) => {
      const spec = "tcp:" + port;
      const existing = call(["reverse", "--list"]).split(/\r?\n/).map(line => line.split(/\s+/))
        .find(mapping => mapping.at(-2) === spec);
      if (existing?.at(-1) === spec) return;
      if (existing) throw new Error("The QA device already has a different reverse mapping for " + spec);
      call(["reverse", "--no-rebind", spec, spec]);
      cleanups.push(() => { tryCommand(adb, ["-s", serial!, "reverse", "--remove", spec]); });
    },
    install: (binary: string) => {
      const installed = tryCommand(adb, ["-s", serial!, "shell", "dumpsys", "package", appIds.android]);
      const version = /Expo-Go-([0-9.]+)\.apk$/.exec(binary)?.[1];
      if (!version || installed?.match(/versionName=([^\s]+)/)?.[1] !== version) call(["install", "-r", binary], 180_000);
    },
    stop: () => {
      // DocumentsUI can keep an orphaned ConStat picker task even after Expo Go exits.
      const activities = call(["shell", "dumpsys", "activity", "activities"]);
      if (/com\.android\.documentsui\/\.picker\.PickActivity[^\n]*\n[^\n]*packageName=com\.android\.documentsui[^\n]*\n[^\n]*launchedFromPackage=host\.exp\.exponent/.test(activities)) {
        call(["shell", "am", "force-stop", "com.android.documentsui"]);
      }
      call(["shell", "am", "force-stop", appIds.android]);
    },
    launch: async (url: string) => {
      const start = () => {
        // FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TASK keeps a stale picker out of the new launch.
        const result = call(["shell", "am", "start", "-W", "-f", "0x10008000", "-a", "android.intent.action.VIEW", "-d",
          "'" + url + "&constatQaLaunch=" + randomUUID() + "'", "-p", appIds.android]);
        appendFileSync(join(activeRun, "android-launch.log"), result + "\n", { mode: 0o600 });
        if (!result.includes("Status: ok")) throw new Error("Android did not launch Expo Go. See android-launch.log.");
      };
      const experienceIsOpen = () => /(?:topResumedActivity|mResumedActivity).*host\.exp\.exponent\/\.experience\.ExperienceActivity/
        .test(call(["shell", "dumpsys", "activity", "activities"], 5000));
      start();
      try { await waitFor("The native Expo experience", experienceIsOpen, 6500); }
      catch (error) {
        if (interrupted) throw error;
        // After a process stop, Expo Go can finish its launcher activity without opening the experience.
        start();
        await waitFor("The native Expo experience", experienceIsOpen, 18_000);
      }
    },
    screenshot: (file: string) => {
      const bytes = execFileSync(adb, ["-s", serial!, "exec-out", "screencap", "-p"], { env, timeout: 15_000, maxBuffer: 20_000_000 });
      writeFileSync(file, bytes, { mode: 0o600 });
    },
  };
}

type Simulator = { udid: string; name: string; state: string };
async function iosDevice() {
  const devices = (): Simulator[] => Object.values(
    JSON.parse(command(xcrun, ["simctl", "list", "devices", "available", "-j"])).devices as Record<string, Simulator[]>,
  ).flat();
  let device = devices().find(item => item.name === simulatorName);
  if (!device) {
    const listing = JSON.parse(command(xcrun, ["simctl", "list", "-j"]));
    const runtime = listing.runtimes.filter((item: { identifier: string; isAvailable: boolean }) =>
      item.isAvailable && item.identifier.startsWith("com.apple.CoreSimulator.SimRuntime.iOS-")).at(-1);
    if (!runtime) throw new Error("Install an iOS simulator runtime in Xcode’s Components settings.");
    const phone = listing.devicetypes.find((item: { name: string }) => item.name === "iPhone 17") ??
      listing.devicetypes.filter((item: { name: string }) => /^iPhone \d+/.test(item.name)).at(-1);
    if (!phone) throw new Error("Xcode did not report a usable iPhone simulator model.");
    const udid = command(xcrun, ["simctl", "create", simulatorName, phone.identifier, runtime.identifier]);
    device = { name: simulatorName, udid, state: "Shutdown" };
  }
  const id = device.udid;
  if (device.state === "Shutdown") {
    command(xcrun, ["simctl", "boot", id], { timeout: 90_000 });
    cleanups.push(() => { tryCommand(xcrun, ["simctl", "shutdown", id]); });
  }
  command(xcrun, ["simctl", "bootstatus", id, "-b"], { timeout: 180_000 });
  // The Passwords system sheet can cover the app without appearing in XCTest’s tree.
  // Set AutoFill off on this dedicated simulator so disposable credentials stay out of Passwords.
  command(xcrun, ["simctl", "spawn", id, "defaults", "write", "com.apple.WebUI", "AutoFillPasswords", "-bool", "false"]);
  return {
    id,
    reverse: (_port: number) => {},
    install: (binary: string) => {
      if (tryCommand(xcrun, ["simctl", "get_app_container", id, appIds.ios])) return;
      const folder = mkdtempSync(join(qaHome, "expo-go-ios-"));
      cleanups.push(() => rmSync(folder, { force: true, recursive: true }));
      const extracted = join(folder, "Expo Go.app");
      mkdirSync(extracted);
      command("/usr/bin/tar", ["-xzf", binary, "-C", extracted], { timeout: 120_000 });
      const nested = readdirSync(extracted).find(file => file.endsWith(".app"));
      const app = nested ? join(extracted, nested) : extracted;
      if (!existsSync(join(app, "Info.plist"))) throw new Error("Expo Go simulator archive did not contain an app.");
      command(xcrun, ["simctl", "install", id, app], { timeout: 180_000 });
    },
    stop: () => { tryCommand(xcrun, ["simctl", "terminate", id, appIds.ios]); },
    launch: (url: string) => { command(xcrun, ["simctl", "openurl", id, url]); },
    screenshot: (file: string) => { command(xcrun, ["simctl", "io", id, "screenshot", file]); },
  };
}

function installIosDocument(id: string, filename: string, bytes: Buffer) {
  const fixture = join(mobile, "qa/ios-file-fixture");
  const app = join(activeRun, "ConStat QA Files.app");
  const bundle = "com.constat.qa.files";
  if (tryCommand(xcrun, ["simctl", "get_app_container", id, bundle, "data"])) {
    throw new Error("The simulator already has a ConStat QA Files fixture.");
  }
  mkdirSync(app, { mode: 0o700 });
  copyFileSync(join(fixture, "Info.plist"), join(app, "Info.plist"));
  command(xcrun, ["--sdk", "iphonesimulator", "clang", "-arch", process.arch, "-mios-simulator-version-min=17.0",
    "-framework", "UIKit", "-lobjc", join(fixture, "main.m"), "-o", join(app, "Fixture")]);
  command("/usr/bin/codesign", ["--sign", "-", app]);
  command(xcrun, ["simctl", "install", id, app]);
  cleanups.push(() => { tryCommand(xcrun, ["simctl", "uninstall", id, bundle]); });
  const documents = join(command(xcrun, ["simctl", "get_app_container", id, bundle, "data"]), "Documents");
  mkdirSync(documents, { recursive: true });
  writeFileSync(join(documents, filename), bytes, { mode: 0o600 });
}

type PickerElement = { AXLabel?: string; AXUniqueId?: string; type?: string; children?: PickerElement[] };
function pickerHas(element: PickerElement, matches: (item: PickerElement) => boolean): boolean {
  return matches(element) || !!element.children?.some(child => pickerHas(child, matches));
}

function iosPickerAt(id: string, x: number, y: number): PickerElement | undefined {
  const response = tryCommand(axe, ["describe-ui", "--minimal-keys", "--point", x + "," + y, "--udid", id]);
  return response ? JSON.parse(response) as PickerElement : undefined;
}

async function pickIosLibraryPhoto(device: Awaited<ReturnType<typeof iosDevice>>) {
  // PHPicker’s remote elements are available to AXe’s hit-test, outside the app’s tree.
  await waitFor("The iOS photo library", () => {
    const collections = iosPickerAt(device.id, 245, 100);
    return collections && pickerHas(collections, item => /\bCollections\b/.test(item.AXLabel ?? ""));
  }, 15_000);
  const banner = iosPickerAt(device.id, 172, 162);
  const hasBanner = banner && pickerHas(banner, item => (item.AXLabel ?? "").includes("Private Access"));
  // simctl imports the new sample first in the grid. The privacy banner shifts the grid down.
  const y = hasBanner ? "368" : "210";
  device.screenshot(join(activeRun, "ios-photo-library.png"));
  command(axe, ["tap", "-x", "65", "-y", y, "--udid", device.id]);
}

async function pickIosDocument(device: Awaited<ReturnType<typeof iosDevice>>, name: string) {
  const id = device.id;
  const tap = (x: number, y: number) => command(axe, ["tap", "-x", String(x), "-y", String(y), "--udid", id]);
  // The remote Files view is outside Maestro’s app tree. Hit-test the picker before sending
  // input so these simulator-specific points cannot type into the underlying form.
  await waitFor("The iOS Files search field", () => {
    const search = iosPickerAt(id, 100, 154);
    return search && pickerHas(search, item => item.type === "SearchField" || item.AXLabel === "Search");
  }, 15_000);
  device.screenshot(join(activeRun, "ios-files-picker.png"));
  tap(100, 154);
  await pause(700);
  command(axe, ["type", name, "--udid", id]);
  const fileAt = (y: number) => {
    const cell = iosPickerAt(id, 70, y);
    return cell && pickerHas(cell, item => item.AXLabel?.includes(name) === true || item.AXUniqueId?.includes(name) === true);
  };
  const filePoint = () => [397, 360, 331, 295].find(fileAt);
  await waitFor("The disposable file in iOS Files search", () => filePoint() !== undefined, 50_000);
  // Commit the search before selecting the grid result so the touch selects the document.
  command(axe, ["key", "40", "--udid", id]);
  await waitFor("The disposable file after committing the search", () => filePoint() !== undefined, 15_000);
  device.screenshot(join(activeRun, "ios-files-search.png"));
  const location = filePoint();
  if (location !== undefined) tap(70, location);
  await pause(1000);
  const remaining = filePoint();
  if (remaining !== undefined) tap(70, remaining);
}

async function metro(apiPort: number) {
  const origin = "http://127.0.0.1:" + metroPort;
  const expectedApi = "http://127.0.0.1:" + apiPort;
  const existing = await waitHttp(origin + "/status");
  if (existing) throw new Error("Metro port " + metroPort + " is already in use. The existing server was left running.");
  const cli = join(mobile, "node_modules/.bin/expo");
  if (!existsSync(cli)) throw new Error("Run npm ci in mobile to install the pinned Expo dependencies.");
  const job = background(cli, ["start", "--go", "--localhost", "--port", String(metroPort), "--max-workers", "2"], join(activeRun, "metro.log"), {
    EXPO_PUBLIC_CONSTAT_API_URL: expectedApi,
    REACT_NATIVE_PACKAGER_HOSTNAME: "127.0.0.1",
    EXPO_NO_DOTENV: "1",
    EXPO_NO_DEV_MENU: "1",
    EXPO_NO_TELEMETRY: "1",
    EXPO_OFFLINE: "1",
    CI: "1",
  });
  await waitFor("Metro", () => job.exitCode === null && waitHttp(origin + "/status"), 90_000);
  const manifest = await fetch(origin, { headers: {
    "expo-platform": platform, "expo-protocol-version": "0", accept: "application/expo+json, application/json",
  }, signal: AbortSignal.timeout(20_000) });
  if (!manifest.ok) throw new Error("Metro failed to serve the Expo Go launch manifest.");
  const { launchAsset } = await manifest.json() as { launchAsset: { url: string } };
  const bundle = await fetch(launchAsset.url, { signal: AbortSignal.timeout(180_000) });
  if (!bundle.ok || !(await bundle.text()).includes(expectedApi)) throw new Error("Metro did not bundle the isolated QA API address.");
}

async function metroClient() {
  const sdkMajor = JSON.parse(readFileSync(join(mobile, "package.json"), "utf8")).dependencies.expo.split(".")[0];
  const folder = join(qaHome, "tools/expo-go");
  mkdirSync(folder, { recursive: true });
  const suffix = platform === "android" ? ".apk" : ".tar.gz";
  const cached = readdirSync(folder).find(name => new RegExp("^Expo-Go-" + sdkMajor + "\\.[0-9]+\\.[0-9]+" +
    suffix.replaceAll(".", "\\.") + "$").test(name));
  if (cached) return join(folder, cached);
  const response = await fetch("https://api.expo.dev/v2/versions/latest", { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error("Expo Go version metadata is unavailable.");
  const details = await response.json();
  const url = new URL(details.data.sdkVersions[sdkMajor + ".0.0"][platform === "android" ? "androidClientUrl" : "iosClientUrl"]);
  if (url.origin !== "https://github.com" || !url.pathname.startsWith("/expo/expo-go-releases/releases/download/") ||
    !url.pathname.endsWith(suffix)) throw new Error("Expo Go download was outside Expo’s official releases.");
  const name = url.pathname.split("/").at(-1)!;
  const tag = url.pathname.split("/").at(-2)!;
  const release = await fetch("https://api.github.com/repos/expo/expo-go-releases/releases/tags/" + tag,
    { signal: AbortSignal.timeout(15_000) });
  if (!release.ok) throw new Error("Expo Go checksum metadata is unavailable.");
  const { assets } = await release.json();
  const asset = assets.find((item: { name: string }) => item.name === name);
  const binary = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!binary.ok) throw new Error("Could not download the official Expo Go binary.");
  const bytes = Buffer.from(await binary.arrayBuffer());
  if (!asset || "sha256:" + createHash("sha256").update(bytes).digest("hex") !== asset.digest) {
    throw new Error("Expo Go download did not match its published checksum.");
  }
  const file = join(folder, name);
  writeFileSync(file, bytes, { mode: 0o600 });
  return file;
}

function openApi(stack: ReturnType<typeof localStack>, fixture: Fixture) {
  const sessionDir = join(activeRun, "sessions");
  const sessions = new MobileSessions(sessionDir);
  const api = createMobileApi({ ...stack, sessions });
  let dropReplyFor: string | undefined;
  let expireWorkspace = false;
  let lost = 0;
  const server = createServer((request, response) => {
    const target = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (expireWorkspace && request.method === "GET" && target === "/v1/workspace") {
      expireWorkspace = false;
      response.writeHead(401, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "Sign in again." }));
      return;
    }
    response.once("finish", () => {
      if (response.statusCode >= 400) appendFileSync(join(activeRun, "api.log"),
        `${new Date().toISOString()} ${request.method} ${target} ${response.statusCode}\n`, { mode: 0o600 });
    });
    if (request.method === "PUT" && target === dropReplyFor) {
      const end = response.end.bind(response);
      response.end = ((...args: Parameters<typeof end>) => {
        if (target === dropReplyFor && response.statusCode === 200) {
          dropReplyFor = undefined;
          lost++;
          console.log("Dropped one committed save reply for the retry check.");
          response.write("{", () => response.destroy());
          return response;
        }
        return end(...args);
      }) as typeof response.end;
    }
    api(request, response);
  });
  cleanups.push(() => new Promise<void>(done => {
    server.close(() => { sessions.close(); rmSync(sessionDir, { recursive: true, force: true }); done(); });
    server.closeAllConnections();
  }));
  const started = new Promise<number>((accept, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") accept(address.port);
      else reject(new Error("Could not start the isolated mobile API."));
    });
  });
  return { started, arm: (route = fixture.north + "/diesel/entry") => { dropReplyFor = "/v1/sites/" + route; },
    lost: () => lost, expire: () => { expireWorkspace = true; } };
}

async function runFlow(id: string, name: string, variables: Record<string, string>) {
  if (interrupted) throw new Error("Native QA interrupted.");
  let output = join(activeRun, name);
  for (let repeat = 2; existsSync(output); repeat++) output = join(activeRun, name + "-" + repeat);
  mkdirSync(output, { mode: 0o700 });
  console.log("Running Maestro " + name + ".");
  const settings = { ...env, ...Object.fromEntries(Object.entries(variables).map(([key, value]) => ["MAESTRO_" + key, value])) };
  const child = spawn(maestro, ["test", "--device", id, "--no-ansi", "--format", "junit", "--output", join(output, "report.xml"),
    "--debug-output", output, "--test-output-dir", output, join(flowDir, name + ".yaml")], {
    cwd: mobile, env: settings, stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  activeProcess = trackProcess(child);
  const secrets = Object.entries(variables).filter(([key]) => /EMAIL|PASSWORD/.test(key)).map(([, value]) => value);
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { log += chunk.toString(); });
  const status = await new Promise<number | null>((accept, reject) => {
    child.once("error", reject);
    child.once("close", accept);
  });
  activeProcess = undefined;
  const redact = (content: string) => secrets.reduce((clean, value) => clean.replaceAll(value, "[disposable QA sign-in]"), content);
  writeFileSync(join(output, "console.log"), redact(log), { mode: 0o600 });
  for (const file of readdirSync(output, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !/\.(?:json|log|xml)$/.test(file.name)) continue;
    const path = join(file.parentPath, file.name);
    const content = readFileSync(path, "utf8");
    const sanitized = redact(content);
    if (sanitized !== content) writeFileSync(path, sanitized);
  }
  if (status !== 0) throw new Error("Maestro " + name + " failed. See " + output);
  console.log("Passed " + name + ".");
}

type StagingFixture = { north: string; south: string; email: string; password: string };

function readStagingFixture(): StagingFixture {
  const file = process.env.CONSTAT_STAGING_NATIVE_QA_FILE;
  if (!file || (statSync(file).mode & 0o077) !== 0) throw new Error("Supply a private staging QA fixture file (chmod 600).");
  const fixture = (JSON.parse(readFileSync(file, "utf8")) as Partial<Record<Platform, StagingFixture>>)[platform];
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!fixture || !uuid.test(fixture.north) || !uuid.test(fixture.south) || fixture.north === fixture.south ||
      !/^constat-mobile-staging-[a-z0-9-]+@example\.test$/.test(fixture.email) || !fixture.password) {
    throw new Error("Use a disposable standalone staging account and two dedicated QA sites.");
  }
  return fixture;
}

async function runStandalone(binary: string) {
  if (smoke || selectedCases.length) throw new Error("--standalone runs its own focused staging flows.");
  const fixture = readStagingFixture();
  const photo = process.env.CONSTAT_STAGING_QA_PHOTO;
  if (!photo || !/\.jpe?g$/i.test(photo) || !existsSync(photo)) throw new Error("Set CONSTAT_STAGING_QA_PHOTO to a sample JPEG.");
  if (platform === "android" ? !binary.endsWith(".apk") || !existsSync(binary) : !existsSync(join(binary, "Info.plist"))) {
    throw new Error("Pass the standalone APK or iOS simulator .app to --standalone.");
  }
  await waitFor("Staging HTTPS mobile API", () => waitHttp(staging.apiUrl + "/health"));
  const android = platform === "android" ? await androidDevice() : undefined;
  const ios = android ? undefined : await iosDevice();
  const device = android ?? ios!;
  const appId = staging.applicationId;
  const stop = () => {
    if (android) android.call(["shell", "am", "force-stop", appId]);
    else tryCommand(xcrun, ["simctl", "terminate", device.id, appId]);
  };
  const launch = () => {
    stop();
    if (android) {
      const result = android.call(["shell", "am", "start", "-a", "android.intent.action.MAIN",
        "-c", "android.intent.category.LAUNCHER", "-n", appId + "/.MainActivity"]);
      if (!result.includes("Starting: Intent") || /Error:/.test(result)) throw new Error("Android could not launch the standalone app.");
    } else command(xcrun, ["simctl", "launch", device.id, appId]);
  };
  const photoName = "constat-diary-" + randomUUID().slice(0, 8);
  const filename = photoName + ".jpg";
  if (android) {
    android.call(["install", "-r", binary], 180_000);
    android.call(["shell", "mkdir", "-p", "/sdcard/DCIM/Camera"]);
    for (const path of ["/sdcard/Download/" + filename, "/sdcard/DCIM/Camera/" + filename]) {
      android.call(["push", photo, path]);
      cleanups.push(() => { android.call(["shell", "rm", "-f", path]); });
      android.call(["shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file://" + path]);
    }
    await waitFor("The sample image in Android Photos", () => android.call(["shell", "content", "query", "--uri",
      "content://media/external/images/media", "--projection", "_display_name"]).includes(filename), 12_000);
  } else {
    command(xcrun, ["simctl", "install", device.id, binary], { timeout: 180_000 });
    installIosDocument(device.id, filename, readFileSync(photo));
    command(xcrun, ["simctl", "addmedia", device.id, photo]);
  }
  cleanups.push(stop);
  const values = {
    APP_ID: appId, EMAIL: fixture.email, PASSWORD: fixture.password, NORTH: fixture.north, SOUTH: fixture.south,
    PHOTO_FILE: photoName + "\\.jpg(?:,.*)?", DIARY_TEXT: "Standalone diary photo " + photoName.slice(-8),
  };
  try {
    launch();
    await runFlow(device.id, "standalone-sign-in", values);
    launch();
    await runFlow(device.id, "resume-site-switch", values);
    await runFlow(device.id, "standalone-diary-library", values);
    if (ios) await pickIosLibraryPhoto(ios);
    await runFlow(device.id, "standalone-diary-picker", values);
    if (ios) await pickIosDocument(ios, photoName);
    await runFlow(device.id, "standalone-diary", values);
  } catch (error) {
    try { device.screenshot(join(activeRun, "failed-screen.png")); } catch { /* The device can disconnect during a failure. */ }
    throw error;
  }
}

async function main() {
  await requireTools();
  if (doctor) return;
  lockRunner();
  const base = join(qaHome, "runs");
  mkdirSync(base, { recursive: true, mode: 0o700 });
  activeRun = mkdtempSync(join(base, platform + "-"));
  console.log("Native QA artifacts: " + activeRun);
  if (standalone) return runStandalone(standalone);
  const stack = await qaStack();
  const android = platform === "android" ? await androidDevice() : undefined;
  const ios = android ? undefined : await iosDevice();
  const device = android ?? ios!;
  const fixture = await makeRecordingFixture(stack, selectedCases.includes("form-date"));
  const server = openApi(stack, fixture);
  const apiPort = await server.started;
  await waitFor("Mobile API", () => waitHttp("http://127.0.0.1:" + apiPort + "/health"));
  await metro(apiPort);
  device.reverse(apiPort);
  device.reverse(metroPort);
  device.install(await metroClient());
  const iosBill = !android && (selectedCases.includes("ios-attachment") || everyday || draftMedia) && existsSync(axe)
    ? "constat-bill-" + fixture.companyId.slice(0, 8) : undefined;
  if (iosBill) installIosDocument(device.id, iosBill + ".pdf", Buffer.from(billPdf(), "base64"));
  cleanups.push(() => device.stop());
  const appLink = "exp://127.0.0.1:" + metroPort +
    "?__expo_disable_onboarding=1&__expo_disable_fab=1&__expo_disable_auto_launch=1";
  const launch = async () => {
    device.stop();
    await device.launch(appLink);
  };
  const values = {
    APP_ID: appIds[platform],
    EMAIL: fixture.employee.email, PASSWORD: fixture.employee.password,
    OWNER_EMAIL: fixture.owner.email, OWNER_PASSWORD: fixture.owner.password,
    CO_ADMIN_EMAIL: fixture.coAdmin.email, CO_ADMIN_PASSWORD: fixture.coAdmin.password,
    NORTH: fixture.north, SOUTH: fixture.south, HOURS: fixture.hours, KILOMETRES: fixture.kilometres,
    TODAY: displayDate(fixture.date), PREVIOUS_DAY: displayDate(shiftDay(fixture.date, -1)),
    SOUTH_ENGINEER: fixture.roster.find(row => row.project_id === fixture.south)!.id,
    CUSTOM_MATERIAL: "custom:" + fixture.customMaterial, CUSTOM_ACTIVITY: "custom:" + fixture.customActivity,
  };
  try {
    await launch();
    const initialFlow = selectedCases.length ? "sign-in" : "smoke";
    try {
      await runFlow(device.id, initialFlow, values);
    } catch (error) {
      const metroLog = readFileSync(join(activeRun, "metro.log"), "utf8");
      if (!android || interrupted || !/\[runtime not ready\].*EventEmitter.*undefined/.test(metroLog)) throw error;
      // Expo Go can start JavaScript before its native bridge on a cold Android boot.
      renameSync(join(activeRun, initialFlow), join(activeRun, initialFlow + "-expo-startup"));
      console.log("Expo Go did not initialize its Android runtime. Relaunching once.");
      await launch();
      await runFlow(device.id, initialFlow, values);
    }
    if (!selectedCases.length) {
      await launch();
      await runFlow(device.id, "resume-site-switch", values);
    }
    if (shouldRun("recording")) await runFlow(device.id, "recording", values);
    for (const name of formCases) {
      if (selectedCases.includes(name)) await runFlow(device.id, name, values);
    }
    if (recovery) {
      await runFlow(device.id, "draft-configured-start", values);
      await launch();
      await runFlow(device.id, "draft-configured-resume", values);
      server.arm();
      await runFlow(device.id, "draft-diesel-lost", values);
      await launch();
      await runFlow(device.id, "draft-diesel-confirm", values);
    }
    if (shouldRun("retry") || recovery) {
      if (!recovery) { server.arm(); await runFlow(device.id, "retry", values); }
      if (server.lost() !== 1) throw new Error("Did not exercise the lost-response fault.");
      const [legacy, versioned] = await Promise.all([
        fixture.ownerClient.from("diesel_logs").select("id", { count: "exact", head: true })
          .eq("project_id", fixture.north).eq("record_date", fixture.date),
        fixture.ownerClient.from("default_tracking_entries").select("id", { count: "exact", head: true })
          .eq("project_id", fixture.north).eq("record_date", fixture.date).eq("metric_id", "diesel"),
      ]);
      if (legacy.error || versioned.error || (legacy.count ?? 0) + (versioned.count ?? 0) !== 1) {
        throw new Error("The lost reply and retry should leave exactly one diesel record.");
      }
      console.log("The retry check found exactly one diesel record in the QA database.");
    }
    if (selectedCases.includes("material-receipt") && !everyday && !selectedCases.includes("materials")) {
      await runFlow(device.id, "material-receipt", values);
    }
    if (everyday) await runFlow(device.id, "everyday-entries", values);
    else for (const name of dailyFlows) {
      if (selectedCases.includes(name)) await runFlow(device.id, name, values);
    }
    if (android && (shouldRun("android-attachment") || everyday)) {
      const bill = join(activeRun, "constat-native-qa-bill.pdf");
      writeFileSync(bill, Buffer.from(billPdf(), "base64"), { mode: 0o600 });
      const invalid = join(activeRun, "constat-native-qa-invalid.pdf");
      writeFileSync(invalid, "Disposable invalid PDF", { mode: 0o600 });
      for (const source of [bill, invalid]) {
        const target = "/sdcard/Download/" + source.split("/").at(-1);
        android.call(["push", source, target]);
        cleanups.push(() => { android.call(["shell", "rm", "-f", target]); });
        android.call(["shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file://" + target]);
      }
      await waitFor("The QA PDF in Android Downloads", () => android.call(["shell", "content", "query", "--uri",
        "content://media/external/downloads", "--projection", "_display_name"]).includes("constat-native-qa-bill.pdf"), 12_000);
      await runFlow(device.id, "android-attachment", values);
    }
    if (iosBill && !draftMedia) {
      await runFlow(device.id, "ios-attachment-picker", values);
      await pickIosDocument(device, iosBill);
      await runFlow(device.id, "ios-attachment", values);
    } else if (platform === "ios" && everyday) {
      console.log("iOS attachment check skipped because AXe is unavailable.");
    }
    if (selectedCases.includes("attendance-conflict")) {
      await runFlow(device.id, "draft-standard-start", values);
      const date = shiftDay(fixture.date, -1);
      await saveFixtureAttendance(fixture.ownerClient, fixture.south, date,
        fixture.roster.filter(row => row.project_id === fixture.south).map(row => ({
          employee_id: row.id, status: "absent", notes: "Website attendance won",
        })));
      await runFlow(device.id, "attendance-conflict", values);
      const saved = await fixture.ownerClient.from("technical_attendance").select("status,notes")
        .eq("project_id", fixture.south).eq("record_date", date);
      if (saved.error || !saved.data?.length || saved.data.some(row => row.status !== "absent" || row.notes !== "Website attendance won"))
        throw new Error("The stale mobile save changed the website's attendance.");
    }
    if (selectedCases.includes("attendance-retry")) {
      await runFlow(device.id, "draft-standard-start", values);
      const before = server.lost();
      server.arm(fixture.south + "/attendance");
      await runFlow(device.id, "attendance-reply-lost", values);
      if (server.lost() !== before + 1) throw new Error("The committed attendance reply was not dropped.");
      const date = shiftDay(fixture.date, -1);
      const edit = await fixture.ownerClient.from("technical_attendance")
        .update({ notes: "Website changed attendance after the save", status: "absent" })
        .eq("project_id", fixture.south).eq("record_date", date).select("id").single();
      if (edit.error) throw new Error("Could not correct the saved QA attendance. " + edit.error.message);
      await launch();
      await runFlow(device.id, "attendance-confirm-saved", values);
      const saved = await fixture.ownerClient.from("technical_attendance").select("id,status,notes")
        .eq("project_id", fixture.south).eq("record_date", date).single();
      if (saved.error || saved.data.id !== edit.data.id || saved.data.status !== "absent" ||
        saved.data.notes !== "Website changed attendance after the save")
        throw new Error("Attendance recovery overwrote the newer correction.");
    }
    if (recovery) {
      await runFlow(device.id, "draft-standard-start", values);
      await launch();
      await runFlow(device.id, "draft-standard-resume", values);
    }
    if (draftMedia) {
      const photo = join(activeRun, "draft-qa-photo.jpg");
      command("/usr/bin/sips", ["-s", "format", "jpeg", join(mobile, "assets/staging-icon.png"), "--out", photo]);
      const billName = "constat-draft-bill-" + fixture.companyId.slice(0, 8) + ".pdf";
      if (android) {
        const bill = join(activeRun, billName);
        writeFileSync(bill, Buffer.from(billPdf(), "base64"), { mode: 0o600 });
        android.call(["shell", "mkdir", "-p", "/sdcard/DCIM/Camera"]);
        for (const [file, target] of [[photo, "/sdcard/DCIM/Camera/draft-qa-photo.jpg"], [bill, "/sdcard/Download/" + billName]]) {
          android.call(["push", file, target]);
          cleanups.push(() => { android.call(["shell", "rm", "-f", target]); });
          android.call(["shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file://" + target]);
        }
      } else command(xcrun, ["simctl", "addmedia", device.id, photo]);
      await runFlow(device.id, "standalone-diary-library", { ...values, DIARY_TEXT: "Native diary draft with private photo" });
      if (ios) await pickIosLibraryPhoto(ios);
      await runFlow(device.id, "draft-media-ready", { ...values, READY: "Photo 1" });
      await launch();
      await runFlow(device.id, "draft-media-diary-resume", values);
      await runFlow(device.id, "draft-media-expense-picker", { ...values, BILL_FILE: billName.replace(".", "\\.") });
      if (ios && iosBill) await pickIosDocument(ios, iosBill);
      await runFlow(device.id, "draft-media-ready", { ...values, READY: "PDF bill ready" });
      await launch();
      await runFlow(device.id, "draft-media-expense-resume", values);
    }
    if (draftAccess) {
      await runFlow(device.id, recovery ? "draft-machine-start" : "draft-configured-start", values);
      server.expire();
      await launch();
      await runFlow(device.id, "draft-account-isolation", values);
      await runFlow(device.id, recovery ? "draft-machine-resume" : "draft-configured-resume", values);
      await runFlow(device.id, "draft-stale-start", values);
      device.stop();
      const record = await fixture.ownerClient.from("default_tracking_entries").select("id,field_values")
        .eq("project_id", fixture.north).eq("metric_id", "attendance").eq("record_date", fixture.date).single();
      if (record.error || !record.data) throw new Error("Expected a saved configured attendance fixture.");
      const changed = await fixture.ownerClient.from("default_tracking_entries")
        .update({ field_values: { ...(record.data.field_values as Record<string, string>), qa_shift: "Newer server correction" } })
        .eq("id", record.data.id).select("id").single();
      if (changed.error) throw new Error("Could not edit the disposable attendance fixture. " + changed.error.message);
      await launch();
      await runFlow(device.id, "draft-blocked", { ...values, BLOCKED: "This saved record changed.*" });
    }
    if (draftAccess || draftMachineryAccess) {
      await runFlow(device.id, "draft-machine-start", values);
      await launch();
      await runFlow(device.id, "draft-machine-resume", values);
      await runFlow(device.id, "draft-machine-start", values);
      await launch();
      await runFlow(device.id, "draft-signout", values);
      await runFlow(device.id, "draft-machine-start", values);
      device.stop();
      const membership = await fixture.ownerClient.from("project_memberships").select("tracking_metric_ids")
        .eq("project_id", fixture.north).eq("profile_id", fixture.employee.id).single();
      if (membership.error || !membership.data) throw new Error("Expected a disposable QA membership.");
      const revoked = await fixture.ownerClient.from("project_memberships")
        .update({ tracking_metric_ids: membership.data.tracking_metric_ids.filter(id => id !== "daily-machinery-usage") })
        .eq("project_id", fixture.north).eq("profile_id", fixture.employee.id).select("id").single();
      if (revoked.error) throw new Error("Could not revoke edit permission on the QA fixture. " + revoked.error.message);
      await launch();
      await runFlow(device.id, "draft-blocked", { ...values, BLOCKED: ".*view-only.*" });
    }
    if (shouldRun("roles")) await runFlow(device.id, "roles", values);
  } catch (error) {
    try { device.screenshot(join(activeRun, "failed-screen.png")); } catch { /* The CLI may fail after a device disconnect. */ }
    throw error;
  } finally {
    if (android) {
      try { writeFileSync(join(activeRun, "android.log"), android.call(["logcat", "-d", "-t", "1000", "ReactNativeJS:I", "AndroidRuntime:E", "*:S"]), { mode: 0o600 }); }
      catch { /* A crashed emulator can be unavailable before diagnostics. */ }
    }
  }
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    interrupted = true;
    if (activeProcess?.pid) { try { process.kill(-activeProcess.pid, "SIGTERM"); } catch { /* Already stopped. */ } }
  });
}
void main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}).finally(async () => {
  for (const cleanup of cleanups.reverse()) {
    try { await cleanup(); } catch (error) { console.error("Native QA cleanup:", error instanceof Error ? error.message : error); process.exitCode = 1; }
  }
});
