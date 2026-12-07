# Builds, signs and publishes a TaskFlow release that installed copies update to by themselves.
#
#   powershell -File scripts/release.ps1 -Title "Recently deleted"
#
# Before running: bump the version (package.json, src-tauri/Cargo.toml), add its section at the
# top of RELEASE_NOTES.md, commit and push to main.
#
# Needs the update signing key at %USERPROFILE%\.tauri\taskflow-updater.key (never in the repo;
# its public half is plugins.updater.pubkey in tauri.conf.json). If that key is lost, installed
# copies can't verify new updates and must be updated once by hand with a build signed by a new key.
param(
  [Parameter(Mandatory = $true)][string]$Title,
  [string]$KeyPath = (Join-Path $env:USERPROFILE ".tauri\taskflow-updater.key")
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$repo = "Zed124/TaskFlow"

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tag = "v$version"
Write-Host "Releasing TaskFlow $version ($tag)"

# Preconditions: clean, pushed main; key present; tag unused.
if (git status --porcelain) { throw "Uncommitted changes: commit them first." }
if ((git rev-parse --abbrev-ref HEAD) -ne "main") { throw "Not on main." }
git fetch -q origin main
if ((git rev-parse HEAD) -ne (git rev-parse origin/main)) { throw "main isn't pushed (or is behind origin)." }
if (-not (Test-Path $KeyPath)) { throw "Signing key not found at $KeyPath." }
if (-not (Select-String -Path src-tauri/Cargo.toml -Pattern "^version = `"$version`"" -Quiet)) {
  throw "src-tauri/Cargo.toml doesn't have version $version."
}
# Through cmd: in Windows PowerShell, redirecting a native command's stderr under "Stop" throws.
cmd /c "gh release view $tag --repo $repo >nul 2>&1"
if ($LASTEXITCODE -eq 0) { throw "Release $tag already exists." }

# Release notes: the top section of RELEASE_NOTES.md (up to the first ---), without its heading.
$notesAll = Get-Content RELEASE_NOTES.md -Raw
if ($notesAll -notmatch "^# TaskFlow $([regex]::Escape($version))\s") {
  throw "RELEASE_NOTES.md doesn't start with '# TaskFlow $version'."
}
$section = ($notesAll -split "(?m)^---\s*$")[0]
$notes = ($section -replace "^# TaskFlow [^\r\n]*\r?\n", "").Trim()

# Build and sign (createUpdaterArtifacts writes a .sig next to each installer).
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $KeyPath -Raw).Trim()
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
try {
  npm run tauri build
  if ($LASTEXITCODE -ne 0) { throw "Build failed." }
} finally {
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}

$bundle = "src-tauri/target/release/bundle"
$exe = "$bundle/nsis/TaskFlow_${version}_x64-setup.exe"
$msi = "$bundle/msi/TaskFlow_${version}_x64_en-US.msi"
foreach ($f in @($exe, "$exe.sig", $msi)) { if (-not (Test-Path $f)) { throw "Missing $f" } }

# The update manifest installed copies read (plugins.updater.endpoints in tauri.conf.json).
$dist = Join-Path $env:TEMP "taskflow-release-$version"
New-Item -ItemType Directory -Force $dist | Out-Null
$manifest = [ordered]@{
  version   = $version
  notes     = $notes
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = (Get-Content "$exe.sig" -Raw).Trim()
      url       = "https://github.com/$repo/releases/download/$tag/TaskFlow_${version}_x64-setup.exe"
    }
  }
}
$latest = Join-Path $dist "latest.json"
[IO.File]::WriteAllText($latest, ($manifest | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
$notesFile = Join-Path $dist "notes.md"
[IO.File]::WriteAllText($notesFile, "$notes`n`nFull history in [RELEASE_NOTES.md](RELEASE_NOTES.md).`n", [Text.UTF8Encoding]::new($false))

gh release create $tag --repo $repo --target main --latest --title "TaskFlow ${version}: $Title" --notes-file $notesFile $exe $msi $latest
if ($LASTEXITCODE -ne 0) { throw "gh release create failed." }
Remove-Item -Recurse -Force $dist
Write-Host "Published https://github.com/$repo/releases/tag/$tag"
