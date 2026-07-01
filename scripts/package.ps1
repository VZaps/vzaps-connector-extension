param(
  [ValidateSet("store", "dev", "all")]
  [string]$Mode = "store"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root "dist"
$releases = Join-Path $root "releases"
$manifestPath = Join-Path $dist "manifest.json"
$packagePath = Join-Path $root "package.json"

$buildArgs = @()
$validateArgs = @()
$zipSuffix = ""
if ($Mode -eq "dev") {
  $buildArgs += "--dev"
  $validateArgs += "--dev"
  $zipSuffix = "-dev"
} elseif ($Mode -eq "all") {
  $buildArgs += "--all"
  $validateArgs += "--all"
  $zipSuffix = "-all-urls"
}

node (Join-Path $PSScriptRoot "build.mjs") @buildArgs
node (Join-Path $PSScriptRoot "validate.mjs") @validateArgs

$manifest = Get-Content -Raw -Path $manifestPath | ConvertFrom-Json
$package = Get-Content -Raw -Path $packagePath | ConvertFrom-Json
$packageName = if ($package.name) { $package.name } else { "vzaps-connector" }
$zipPath = Join-Path $releases ($packageName + $zipSuffix + "-" + $manifest.version + ".zip")

New-Item -ItemType Directory -Force -Path $releases | Out-Null
if (Test-Path $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

Compress-Archive -Path (Join-Path $dist "*") -DestinationPath $zipPath -Force
Write-Host "Packaged extension at $zipPath"
