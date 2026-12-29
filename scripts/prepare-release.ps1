param(
  [Parameter(Mandatory)][string]$Tag,
  [string]$OutputDirectory = 'release',
  [switch]$ValidateOnly
)

$ErrorActionPreference = 'Stop'
$package = Get-Content -LiteralPath 'package.json' -Raw -Encoding utf8 | ConvertFrom-Json
$version = $package.version
if ($Tag -cne "v$version" -or $Tag -cnotmatch '^v\d+\.\d+\.\d+$') {
  throw "标签 $Tag 与项目版本 $version 不一致或格式无效。"
}

$changelog = Get-Content -LiteralPath 'CHANGELOG.md' -Raw -Encoding utf8
$sections = $changelog -split '(?m)(?=^## )'
$pattern = '^## ' + [regex]::Escape($version) + '[ \t]*\r?\n'
$entries = @($sections | Where-Object { $_ -match $pattern })
if ($entries.Count -ne 1) { throw "CHANGELOG.md 必须包含唯一的 $version 章节。" }
$notes = ($entries[0] -replace $pattern, '').Trim()
if (-not $notes) { throw '更新记录不能为空。' }
if ($ValidateOnly) { return }

# GitHub 上传时会改写中文文件名，先统一发布名再生成校验清单。
$localInstaller = Join-Path $OutputDirectory "$($package.productName)-$version-win-x64-Setup.exe"
$installer = "Suijian-$version-win-x64-Setup.exe"
$installerPath = Join-Path $OutputDirectory $installer
Copy-Item -LiteralPath $localInstaller -Destination $installerPath
$hash = (Get-FileHash -LiteralPath $installerPath -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $installer" | Set-Content -LiteralPath (Join-Path $OutputDirectory 'SHA256SUMS.txt') -Encoding utf8NoBOM
$notes | Set-Content -LiteralPath (Join-Path $OutputDirectory 'release-notes.md') -Encoding utf8NoBOM
$installerPath
