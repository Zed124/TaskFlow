# Starts a TaskFlow release: checks everything is ready, then pushes the version tag. GitHub
# Actions (.github/workflows/release.yml) builds Windows and macOS, signs the update files and
# publishes the release with latest.json, which installed copies update from.
#
#   powershell -File scripts/release.ps1
#
# Before running: bump the version (package.json, src-tauri/Cargo.toml), add its section at the
# top of RELEASE_NOTES.md ("# TaskFlow <version>: <title>"), commit and push to main.
#
# The update signing key lives in the repository secret TAURI_SIGNING_PRIVATE_KEY (a copy of
# %USERPROFILE%\.tauri\taskflow-updater.key, never in the repo; its public half is
# plugins.updater.pubkey in tauri.conf.json). If that key is lost, installed copies can't verify
# new updates and must be updated once by hand with a build signed by a new key.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$repo = "Zed124/TaskFlow"

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tag = "v$version"
Write-Host "Releasing TaskFlow $version ($tag)"

# Preconditions: clean, pushed main; versions and notes agree; tag unused; signing secret set.
if (git status --porcelain) { throw "Uncommitted changes: commit them first." }
if ((git rev-parse --abbrev-ref HEAD) -ne "main") { throw "Not on main." }
git fetch -q origin main
if ((git rev-parse HEAD) -ne (git rev-parse origin/main)) { throw "main isn't pushed (or is behind origin)." }
if (-not (Select-String -Path src-tauri/Cargo.toml -Pattern "^version = `"$version`"" -Quiet)) {
  throw "src-tauri/Cargo.toml doesn't have version $version."
}
$notes = Get-Content RELEASE_NOTES.md -Raw
if ($notes -notmatch "^# TaskFlow $([regex]::Escape($version))[:\s]") {
  throw "RELEASE_NOTES.md doesn't start with '# TaskFlow $version'."
}
# Through cmd: in Windows PowerShell, redirecting a native command's stderr under "Stop" throws.
cmd /c "gh release view $tag --repo $repo >nul 2>&1"
if ($LASTEXITCODE -eq 0) { throw "Release $tag already exists." }
if (git tag --list $tag) { throw "Tag $tag already exists locally." }
$secrets = gh secret list --repo $repo
if ($LASTEXITCODE -ne 0) { throw "Couldn't list the repository secrets (gh auth?)." }
if (-not ($secrets -match "^TAURI_SIGNING_PRIVATE_KEY\s")) {
  throw "The repository secret TAURI_SIGNING_PRIVATE_KEY is not set (see the README's Releasing section)."
}

git tag -a $tag -m "TaskFlow $version"
git push origin $tag
if ($LASTEXITCODE -ne 0) { throw "Pushing the tag failed." }
Write-Host "Tag pushed. The build takes about 15 minutes: https://github.com/$repo/actions/workflows/release.yml"
Write-Host "The release appears at https://github.com/$repo/releases/tag/$tag when every build is done."
