param([Parameter(Mandatory=$true)][string]$Archive,[Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$version = '1.0.2535.41'
if (!(Test-Path -LiteralPath $Archive)) {
    Invoke-WebRequest -UseBasicParsing "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $Archive
}
if ((Get-FileHash -LiteralPath $Archive).Hash -ne 'C9C5518E4D7EFA9079AD87BAFB64F3C8E8EDCA0E95D34DF878034B880A7AF56B') {throw 'WebView2 SDK checksum mismatch'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$package = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Archive).Path)
try {
    foreach ($entry in @('lib/net462/Microsoft.Web.WebView2.WinForms.dll','lib/net462/Microsoft.Web.WebView2.Core.dll','build/native/x64/WebView2Loader.dll','LICENSE.txt')) {
        $name = [IO.Path]::GetFileName($entry)
        if ($name -eq 'LICENSE.txt') {$name = 'WebView2-LICENSE.txt'}
        [IO.Compression.ZipFileExtensions]::ExtractToFile($package.GetEntry($entry),(Join-Path $OutputDirectory $name),$true)
    }
} finally {$package.Dispose()}
