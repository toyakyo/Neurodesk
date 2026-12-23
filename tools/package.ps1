# Checks the extension and builds dist/Neurodesk-<version>.zip. Used by both workflows; also runs locally.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$manifest = Get-Content manifest.json -Raw -Encoding utf8 | ConvertFrom-Json
$version = $manifest.version

foreach ($script in Get-ChildItem *.js) {
    node --check $script.Name
    if ($LASTEXITCODE -ne 0) { throw "Syntax error in $($script.Name)" }
}
$referenced = @($manifest.background.service_worker, $manifest.options_page) + $manifest.icons.PSObject.Properties.Value
foreach ($file in $referenced) {
    if (-not (Test-Path $file)) { throw "manifest.json refers to a missing file: $file" }
}
if (-not (Select-String -Path CHANGELOG.md -Pattern "^## $([regex]::Escape($version))\s*$" -Quiet)) {
    throw "CHANGELOG.md has no entry for $version"
}

$stage = 'dist/Neurodesk'
if (Test-Path dist) { Remove-Item dist -Recurse -Force }
New-Item -ItemType Directory $stage | Out-Null
Copy-Item manifest.json, *.js, *.html, *.css, LICENSE, README.md, CHANGELOG.md -Destination $stage
Copy-Item icons -Destination $stage -Recurse
$zip = "dist/Neurodesk-$version.zip"
Compress-Archive -Path "$stage/*" -DestinationPath $zip
$zip
