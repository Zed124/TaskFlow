// Writes the files a GitHub release needs from the built installers in one folder:
//   latest.json  the update manifest installed copies read (plugins.updater.endpoints)
//   notes.md     the release description (top section of RELEASE_NOTES.md)
//   title.txt    the release title (that section's heading)
//
//   node scripts/release-manifest.mjs <folder> <version> <repo>
//
// The folder holds what .github/workflows/release.yml collects from each build:
//   TaskFlow_<v>_x64-setup.exe(.sig)            Windows (NSIS, what installed copies update with)
//   TaskFlow_<v>_aarch64.app.tar.gz(.sig)       macOS, Apple Silicon
//   TaskFlow_<v>_x64.app.tar.gz(.sig)           macOS, Intel
// Keep "windows-x86_64" pointing at the NSIS installer: every Windows copy since 1.2.1 reads it.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, version, repo] = process.argv.slice(2);
if (!dir || !version || !repo) {
  console.error("usage: node scripts/release-manifest.mjs <folder> <version> <repo>");
  process.exit(2);
}
const tag = `v${version}`;

const platforms = {
  "windows-x86_64": `TaskFlow_${version}_x64-setup.exe`,
  "darwin-aarch64": `TaskFlow_${version}_aarch64.app.tar.gz`,
  "darwin-x86_64": `TaskFlow_${version}_x64.app.tar.gz`,
};

const manifest = {
  version,
  notes: "",
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  platforms: {},
};
for (const [platform, file] of Object.entries(platforms)) {
  const sig = join(dir, `${file}.sig`);
  if (!existsSync(join(dir, file)) || !existsSync(sig)) {
    throw new Error(`Missing ${file} or its .sig in ${dir}`);
  }
  manifest.platforms[platform] = {
    signature: readFileSync(sig, "utf8").trim(),
    url: `https://github.com/${repo}/releases/download/${tag}/${file}`,
  };
}

// Release notes: the top section of RELEASE_NOTES.md (up to the first ---).
const all = readFileSync("RELEASE_NOTES.md", "utf8").replace(/\r\n/g, "\n");
const heading = /^# (TaskFlow (\S+?))(?::\s*(.+))?\n/.exec(all);
if (!heading || heading[2] !== version) {
  throw new Error(
    `RELEASE_NOTES.md must start with "# TaskFlow ${version}" (optionally ": Title").`,
  );
}
const notes = all
  .slice(heading[0].length)
  .split(/^---\s*$/m)[0]
  .trim();
manifest.notes = notes;

writeFileSync(join(dir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(
  join(dir, "notes.md"),
  `${notes}\n\nFull history in [RELEASE_NOTES.md](RELEASE_NOTES.md).\n`,
);
writeFileSync(join(dir, "title.txt"), heading[3] ? `${heading[1]}: ${heading[3]}` : heading[1]);
console.log(`latest.json for ${version}: ${Object.keys(manifest.platforms).join(", ")}`);
