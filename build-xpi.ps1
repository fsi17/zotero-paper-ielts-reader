# Build script for Paper IELTS Reader Zotero 7–10+ Plugin (.xpi)
# Uses forward-slash ZIP entry names required by Mozilla/Zotero Gecko loader.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$distDir = Join-Path $root "dist"
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

$manifest = Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json
$version = $manifest.version
$outXpi = Join-Path $distDir "paper-ielts-reader-$version.xpi"
if (Test-Path $outXpi) { Remove-Item -Force $outXpi }

$includeRoots = @("manifest.json", "bootstrap.js", "prefs.js", "content", "locale")

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$zip = [System.IO.Compression.ZipFile]::Open($outXpi, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($relRoot in $includeRoots) {
        $fullPath = Join-Path $root $relRoot
        if (-not (Test-Path $fullPath)) { continue }
        $item = Get-Item $fullPath
        if ($item.PSIsContainer) {
            Get-ChildItem -Path $fullPath -Recurse -File | ForEach-Object {
                $entryName = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
                [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
            }
        } else {
            $entryName = $relRoot.Replace('\', '/')
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $item.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
        }
    }
} finally {
    $zip.Dispose()
}

Write-Output "Built XPI: $outXpi ($([Math]::Round((Get-Item $outXpi).Length / 1KB, 1)) KB)"
