# Bake the public web masthead (including its original logo bezel) for WinForms.
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$css=([Uri](Join-Path $repo 'apps/control-room/src/projection/shell.css')).AbsoluteUri
$logo=([Uri](Join-Path $repo 'apps/assets/stam-logo-64.png')).AbsoluteUri
if(!(Test-Path (Join-Path $repo 'apps/assets/stam-logo-64.png'))){$logo=([Uri](Join-Path $repo 'assets/stam-logo-64.png')).AbsoluteUri}
$title=([Uri](Join-Path $repo 'desktop/theme/optics/Michroma-Regular.ttf')).AbsoluteUri
$caption=([Uri](Join-Path $repo 'desktop/fonts/Barlow-Medium.ttf')).AbsoluteUri
$edge=Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
$temp=Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
[IO.Directory]::CreateDirectory($temp)|Out-Null
Add-Type -AssemblyName System.Drawing
foreach($width in @(620,960,1920)){
    $html=Join-Path $temp "mast-$width.html"
    $capture=Join-Path $temp "mast-$width.png"
    $markup=@"
<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="$css"><style>
@font-face{font-family:MastDisplay;src:url('$title')}@font-face{font-family:MastCaption;src:url('$caption');font-weight:500 700}
.space-experience{--stam-display:MastDisplay,sans-serif;--shell-type:MastCaption,sans-serif}
#root .space-topbar .brand-wordmark{position:absolute;top:50%;left:68px;transform:translateY(-50%);white-space:nowrap}
*{box-sizing:border-box}html,body{margin:0}#root .space-experience>.space-topbar{position:relative;width:${width}px;height:64px;min-height:64px;overflow:hidden;padding:0}
#root .space-topbar img.brand-emblem{position:absolute;left:10px;top:9px;width:46px;height:46px}
body{background:#101317}
#root .space-experience .space-sidebar{position:absolute;left:0;top:80px;width:160px;height:90px;padding:0;margin:0;background:none;box-shadow:none}
#root .space-sidebar button{position:absolute!important;left:0!important;top:0!important;display:block;box-sizing:border-box;width:160px;height:40px;margin:0;padding:0}
#root .space-sidebar button[aria-pressed=true]{top:50px!important}
</style><div id="root"><div class="space-experience"><header class="space-topbar"><img src="$logo" class="brand-emblem"><span class="brand-wordmark">STAM<small>FREIGHT DIVISION</small></span></header><aside class="space-sidebar"><button></button><button aria-pressed="true"></button></aside></div></div>
"@
    [IO.File]::WriteAllText($html,$markup)
    $profile=Join-Path $temp 'edge'
    $argsForEdge=@('--headless=new','--disable-gpu','--no-first-run','--disable-extensions','--hide-scrollbars','--force-device-scale-factor=1','--allow-file-access-from-files',"--user-data-dir=`"$profile`"","--window-size=$width,420","--screenshot=`"$capture`"",'"'+([Uri]$html).AbsoluteUri+'"')
    $proc=Start-Process -FilePath $edge -ArgumentList $argsForEdge -WindowStyle Hidden -Wait -PassThru
    if($proc.ExitCode -or !(Test-Path $capture)){throw "Web mast rendering failed at $width"}
    $image=[Drawing.Bitmap]::FromFile($capture)
    $crop=$image.Clone([Drawing.Rectangle]::new(0,0,$width,64),$image.PixelFormat)
    try{$crop.Save((Join-Path $repo "desktop/theme/web-mast-$width.png"),[Drawing.Imaging.ImageFormat]::Png)}
    finally{$crop.Dispose()}
    if($width -eq 960){
        foreach($face in @('graphite','selected')){
            $y=if($face -eq 'graphite'){80}else{130}
            $key=$image.Clone([Drawing.Rectangle]::new(0,$y,160,40),$image.PixelFormat)
            try{$key.MakeTransparent([Drawing.Color]::FromArgb(16,19,23));if($key.GetPixel(80,20).A -eq 0){throw "Missing button face: $face"};$key.Save((Join-Path $repo "desktop/theme/web-key-$face.png"),[Drawing.Imaging.ImageFormat]::Png)}
            finally{$key.Dispose()}
        }
    }
    $image.Dispose()
}

