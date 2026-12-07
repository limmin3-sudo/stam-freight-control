param([Parameter(Mandatory)][string]$Work,[Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference='Stop'
$runtime='https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-bin-x64.zip'
$model='https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin'
$cache=New-Item -ItemType Directory -Force -Path (Join-Path $Work 'whisper-cache')
$target=New-Item -ItemType Directory -Force -Path (Join-Path $OutputDirectory 'whisper')
function Get-VerifiedFile($Url,$Name,$Hash){
    $file=Join-Path $cache.FullName $Name
    if(!(Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file).Hash -ne $Hash){
        $download=$file+'.'+[Guid]::NewGuid().ToString()+'.download'
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $download
            if((Get-FileHash -LiteralPath $download).Hash -ne $Hash){throw "Unexpected SHA256 for $Name"}
            Move-Item -Force -LiteralPath $download -Destination $file
        }finally{if(Test-Path -LiteralPath $download){Remove-Item -LiteralPath $download}}
    }
    return $file
}
$archive=Get-VerifiedFile $runtime 'whisper-v1.8.3-x64.zip' 'd824b1e37599f882b396e73f1ee0bfd5d0529f700314c48311dcbd00b803321d'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead($archive)
try{
    foreach($name in @('whisper-cli.exe','whisper.dll','ggml.dll','ggml-base.dll','ggml-cpu.dll','SDL2.dll')){
        $entry=@($zip.Entries|Where-Object Name -eq $name)
        if($entry.Count -ne 1){throw "Missing or duplicate runtime file $name"}
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry[0],(Join-Path $target.FullName $name),$true)
    }
}finally{$zip.Dispose()}
$weights=Get-VerifiedFile $model 'ggml-small-q5_1.bin' 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'
Copy-Item -LiteralPath $weights -Destination $target.FullName -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'whisper-licenses/LICENSE-whisper.txt'),(Join-Path $PSScriptRoot 'whisper-licenses/LICENSE-model.txt') -Destination $target.FullName -Force

