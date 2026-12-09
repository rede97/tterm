param(
    [ValidateSet("x64", "arm64")]
    [string]$Architecture = $(if ($env:TTERM_CONPTY_ARCH) { $env:TTERM_CONPTY_ARCH } else { "x64" })
)

$ErrorActionPreference = "Stop"

$version = "1.25.261109001"
$rid = "win-$Architecture"
$expectedDllHash = switch ($Architecture) {
    "x64" { "E971856F89748DC3B458125E9AFDD79B5E9574A7C937676116D3CBBD3B71F492" }
    "arm64" { "3608CEF830A1C4FBBF3981594AD3F64EBE2DF6DB98FE43A48A4CA7D2875D8959" }
}
$expectedConsoleHash = switch ($Architecture) {
    "x64" { "B17E48B07EF153B420F0A6E178BACD31FB4C3390E21AE746586213FC0719A775" }
    "arm64" { "C04334F450B5731930B63A28AC4DA8A058367242DBCF2FB9B323EA25E5A23252" }
}
$source = "https://www.nuget.org/api/v2/package/Microsoft.Windows.Console.ConPTY/$version"

$srcTauri = Resolve-Path (Join-Path $PSScriptRoot "../src-tauri")
$output = Join-Path $srcTauri ".conpty"
$dll = Join-Path $output "conpty.dll"
$console = Join-Path $output "OpenConsole.exe"

function Test-Hash($Path, $Expected) {
    if (-not (Test-Path $Path)) { return $false }
    $stream = [System.IO.File]::OpenRead($Path)
    try {
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $bytes = $sha.ComputeHash($stream) } finally { $sha.Dispose() }
    }
    finally {
        $stream.Dispose()
    }
    return ([System.BitConverter]::ToString($bytes).Replace("-", "") -eq $Expected)
}

function Stage-Binaries {
    $triple = if ($Architecture -eq "arm64") { "aarch64-pc-windows-msvc" } else { "x86_64-pc-windows-msvc" }
    foreach ($profile in @("debug", "release")) {
        foreach ($target in @((Join-Path $srcTauri "target/$profile"), (Join-Path $srcTauri "target/$triple/$profile"))) {
            New-Item -ItemType Directory -Force -Path $target | Out-Null
            Copy-Item $dll $target -Force
            Copy-Item $console $target -Force
        }
    }
}

New-Item -ItemType Directory -Force -Path $output | Out-Null
if (-not ((Test-Hash $dll $expectedDllHash) -and (Test-Hash $console $expectedConsoleHash))) {
    $tempRoot = Join-Path $env:TEMP ("tterm-conpty-" + [guid]::NewGuid().ToString("N"))
    $archive = "$tempRoot.zip"
    try {
        Invoke-WebRequest -UseBasicParsing $source -OutFile $archive
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $tempRoot)
        $downloadedDll = Join-Path $tempRoot "runtimes/$rid/native/conpty.dll"
        $downloadedConsole = Join-Path $tempRoot "build/native/runtimes/$Architecture/OpenConsole.exe"
        if (-not (Test-Hash $downloadedDll $expectedDllHash)) {
            throw "conpty.dll SHA-256 mismatch"
        }
        if (-not (Test-Hash $downloadedConsole $expectedConsoleHash)) {
            throw "OpenConsole.exe SHA-256 mismatch"
        }
        Copy-Item $downloadedDll $dll -Force
        Copy-Item $downloadedConsole $console -Force
    }
    finally {
        if (Test-Path $archive) { Remove-Item $archive -Force }
        if (Test-Path $tempRoot) { Remove-Item $tempRoot -Recurse -Force }
    }
}

@"
Package: Microsoft.Windows.Console.ConPTY
Version: $version
Source: $source
Architecture: $rid
"@ | Set-Content (Join-Path $output "VERSION") -Encoding utf8
Stage-Binaries
Write-Host "ConPTY $version ($rid) ready in $output"
