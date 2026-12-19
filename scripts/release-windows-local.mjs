#!/usr/bin/env node
/**
 * Builds signed Almanac Desktop Windows (x64) installers locally and publishes
 * them (plus updater `latest.json`) directly to `Arya-shivam/almanac-releases`
 * using `gh release` — spending ZERO GitHub Actions minutes.
 *
 * Usage:
 *   node scripts/release-windows-local.mjs
 *   node scripts/release-windows-local.mjs --skip-next   # reuse existing .next/standalone build
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const RELEASES_REPO = "Arya-shivam/almanac-releases";
const skipNext = process.argv.includes("--skip-next");
const nsisOnly = process.argv.includes("--nsis-only");

function run(cmd, args, env) {
  console.log(`\n[release:win] > ${cmd} ${args.join(" ")}`);
  const res = spawnSync(cmd, args, {
    cwd: repoRoot,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function loadOptionalEnvFile(filePath, targetEnv) {
  if (!existsSync(filePath)) return;
  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!targetEnv[key]) targetEnv[key] = val;
  }
}

const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const version = pkg.version;
const tag = `v${version}`;

const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };

// Load optional local desktop secrets file (gitignored) if present
loadOptionalEnvFile(path.join(repoRoot, ".env.desktop.local"), env);

// Public OAuth app identifiers (non-secret; match GitHub repo variables)
env.DOSSIER_DESKTOP_GOOGLE_CLIENT_ID ||=
  "277649035951-2cmr0ebbij7j0kvokt0dea2c495f6oaf.apps.googleusercontent.com";
env.DOSSIER_DESKTOP_GITHUB_CLIENT_ID ||= "Iv23liWNdNgtNaLJea4z";
env.DOSSIER_DESKTOP_GITHUB_APP_SLUG ||= "almanac-work-sync";

// Load Tauri updater signing key
const defaultKeyPath = path.join(os.homedir(), ".tauri", "almanac.key");
if (!env.TAURI_SIGNING_PRIVATE_KEY) {
  if (!existsSync(defaultKeyPath)) {
    console.error(`[release:win] Missing updater signing key at ${defaultKeyPath}`);
    process.exit(1);
  }
  env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(defaultKeyPath, "utf8").trim();
  console.log(`[release:win] Loaded updater signing key from ${defaultKeyPath}`);
}

console.log(`[release:win] Preparing Almanac Desktop ${tag} (Windows x64 local build)...`);

if (!skipNext) {
  run("corepack", ["yarn", "prisma", "generate"], env);
  run("corepack", ["yarn", "build"], env);
} else {
  console.log("[release:win] --skip-next set: reusing existing Next.js production build.");
}

run("node", ["scripts/prepare-desktop-sidecar.mjs"], env);
run("node", ["scripts/build-desktop.mjs", ...(nsisOnly ? ["--bundles", "nsis"] : [])], env);

// Locate built installers + signatures
const bundleRoot = path.join(repoRoot, "src-tauri", "target", "release", "bundle");
const nsisDir = path.join(bundleRoot, "nsis");
const msiDir = path.join(bundleRoot, "msi");

function findAsset(dir, suffix) {
  if (!existsSync(dir)) return null;
  const match = readdirSync(dir).find((f) => f.includes(version) && f.endsWith(suffix));
  return match ? path.join(dir, match) : null;
}

const nsisExe = findAsset(nsisDir, "-setup.exe");
const nsisSig = nsisExe ? `${nsisExe}.sig` : null;
const msiFile = findAsset(msiDir, ".msi");
const msiSig = msiFile ? `${msiFile}.sig` : null;

if (!nsisExe || !nsisSig || !existsSync(nsisSig)) {
  console.error("[release:win] Could not find signed NSIS installer (.exe + .exe.sig) in", nsisDir);
  process.exit(1);
}

const releaseNotes = [
  "Almanac Desktop installers for Windows and macOS.",
  "",
  "### Auto-Update",
  "Already installed Almanac? Click the highlighted **Update available** button in the sidebar (or **Tray → Check for Updates…**) to upgrade in place while keeping your workspace data intact.",
  "",
  "### Fresh Downloads",
  "- **Windows (x64)**: Download the `x64-setup.exe` (NSIS) or `x64_en-US.msi` installer.",
  "- **macOS (Apple Silicon M1–M4)**: Download the `aarch64.dmg` (when attached).",
  "",
  "### First-Launch Note",
  "- **Windows SmartScreen**: Click **More info → Run anyway** on first launch.",
].join("\n");

const baseDownloadUrl = `https://github.com/${RELEASES_REPO}/releases/download/${tag}`;

// Preserve any existing platforms (e.g. macOS) if this tag already has a latest.json
let existingPlatforms = {};
try {
  const existingJson = execFileSync(
    "gh",
    ["release", "download", tag, "-R", RELEASES_REPO, "-p", "latest.json", "-O", "-"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  const parsed = JSON.parse(existingJson);
  if (parsed && typeof parsed.platforms === "object" && parsed.platforms) {
    existingPlatforms = parsed.platforms;
  }
} catch {
  // Release or latest.json does not exist yet — starting fresh.
}

const nsisName = path.basename(nsisExe);
const nsisSignature = readFileSync(nsisSig, "utf8").trim();
const platforms = {
  ...existingPlatforms,
  "windows-x86_64-nsis": {
    signature: nsisSignature,
    url: `${baseDownloadUrl}/${nsisName}`,
  },
};

const uploadFiles = [nsisExe, nsisSig];

if (msiFile && msiSig && existsSync(msiSig)) {
  const msiName = path.basename(msiFile);
  const msiSignature = readFileSync(msiSig, "utf8").trim();
  platforms["windows-x86_64-msi"] = {
    signature: msiSignature,
    url: `${baseDownloadUrl}/${msiName}`,
  };
  platforms["windows-x86_64"] = {
    signature: msiSignature,
    url: `${baseDownloadUrl}/${msiName}`,
  };
  uploadFiles.push(msiFile, msiSig);
} else {
  platforms["windows-x86_64"] = {
    signature: nsisSignature,
    url: `${baseDownloadUrl}/${nsisName}`,
  };
}

const latestJsonDir = path.join(bundleRoot, "updater");
mkdirSync(latestJsonDir, { recursive: true });
const latestJsonPath = path.join(latestJsonDir, "latest.json");
const latestManifest = {
  version,
  notes: releaseNotes,
  pub_date: new Date().toISOString(),
  platforms,
};
writeFileSync(latestJsonPath, JSON.stringify(latestManifest, null, 2) + "\n", "utf8");
uploadFiles.push(latestJsonPath);

// Create or update GitHub Release on public releases repo
let releaseExists = false;
try {
  execFileSync("gh", ["release", "view", tag, "-R", RELEASES_REPO], { stdio: "ignore" });
  releaseExists = true;
} catch {
  releaseExists = false;
}

if (!releaseExists) {
  console.log(`\n[release:win] Creating release ${tag} on ${RELEASES_REPO}...`);
  execFileSync(
    "gh",
    [
      "release",
      "create",
      tag,
      "-R",
      RELEASES_REPO,
      "--target",
      "main",
      "--title",
      `Almanac Desktop ${tag}`,
      "--notes",
      releaseNotes,
      "--latest",
      ...uploadFiles,
    ],
    { cwd: repoRoot, stdio: "inherit" },
  );
} else {
  console.log(`\n[release:win] Updating existing release ${tag} on ${RELEASES_REPO}...`);
  execFileSync(
    "gh",
    ["release", "upload", tag, "-R", RELEASES_REPO, "--clobber", ...uploadFiles],
    { cwd: repoRoot, stdio: "inherit" },
  );
  execFileSync(
    "gh",
    ["release", "edit", tag, "-R", RELEASES_REPO, "--draft=false", "--latest"],
    { cwd: repoRoot, stdio: "inherit" },
  );
}

console.log(`\n[release:win] Published ${tag} to https://github.com/${RELEASES_REPO}/releases/tag/${tag}`);
