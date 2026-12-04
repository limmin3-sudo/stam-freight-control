param(
  [Parameter(Mandatory)][string]$StarBreaker,
  [Parameter(Mandatory)][string]$Live,
  [Parameter(Mandatory)][string]$LocationTemplates,
  [Parameter(Mandatory)][string]$Cache,
  [Parameter(Mandatory)][string]$Output,
  [string]$AcceptedRules
)
$ErrorActionPreference = 'Stop'
$build = (Get-Content -LiteralPath (Join-Path $Live 'build_manifest.id') -Raw | ConvertFrom-Json).Data.RequestedP4ChangeNum
if ($build -ne '13220821') { throw "Unverified placement build $build" }
$tool = (Get-Item -LiteralPath $StarBreaker).FullName
$archive = Join-Path $Live 'Data.p4k'
$extract = Join-Path $Cache 'containers'
[void][IO.Directory]::CreateDirectory($extract)
# Include all six planetary parents and all Lagrange and jump-point containers.
# Only a Child reachable from pyrosystem.xml will be used for a placed station.
$pattern = '(?i)ObjectContainers.PU.system.pyro.(?:pyrosystem|pyro[1-6]|lagrangepoints.pyro[1-6]_l[1-5]|jumppoints.jumppoint_pyro_\w+)\.socpak$'
if ($AcceptedRules) {
  $pattern = '(?i)ObjectContainers.PU.system.(?:pyro|stanton|nyx).(?:[\w]+|lagrangepoints.[\w]+|jumppoints.[\w]+|glaciemring.glaciemring_segment_levski|delamar.delamar)\.socpak$'
  $wanted = [Collections.Generic.HashSet[string]]::new()
  $report = Get-Content -LiteralPath $AcceptedRules -Raw | ConvertFrom-Json -AsHashtable
  if ([string]$report.build -ne $build) { throw 'Contract rules and P4K builds differ' }
  foreach ($definition in $report.definitions) {
    foreach ($set in @($definition.slots, $definition.ancestorSlots)) {
      if ($null -eq $set) { continue }
      foreach ($slot in $set.Values) { foreach ($template in $slot) { [void]$wanted.Add($template) } }
    }
  }
}
& $tool p4k extract --p4k $archive --regex $pattern --output $extract | Out-Null
if ($LASTEXITCODE) { throw "P4K extraction failed" }
$records = @{}
Get-ChildItem -LiteralPath $LocationTemplates -Recurse -File -Filter '*.json' |
  Where-Object { $AcceptedRules -or $_.BaseName -match 'jumppoint_pyro|reststop_pyro_rundown_rr' } |
  ForEach-Object {
    $rec = Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json
    if (($AcceptedRules -and $wanted.Contains($rec._RecordName_)) -or
        $rec._RecordName_ -match '^MissionLocationTemplate\.(JumpPoint_Pyro(?:$|-)|RestStop_Pyro_Rundown_RR(?:$|_))') {
      $records[$rec._RecordId_] = $rec._RecordName_
    }
  }
if (!$records.Count) { throw 'Missing MissionLocationTemplate records' }
$ids = ($records.Keys | ForEach-Object {[regex]::Escape($_)}) -join '|'
$index = @{}
$locations = Get-Content (Join-Path $PSScriptRoot '../data/log-location-index.json') -Raw | ConvertFrom-Json
foreach ($place in $locations.locations) {
  if ($place.id) { $index[($place.system+'/'+$place.id)] = $place.name }
}
function Read-ContainerXml($zip, $entryName) {
  $reader = [IO.StreamReader]::new($zip.GetEntry($entryName).Open())
  try { return [xml]$reader.ReadToEnd() } finally { $reader.Dispose() }
}
$queue = [Collections.Generic.Queue[string]]::new()
$visited = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$systems = if ($AcceptedRules) { @('pyro','stanton','nyx') } else { @('pyro') }
foreach ($system in $systems) { $queue.Enqueue("Data/ObjectContainers/PU/system/$system/${system}system.socpak") }
$rows = while ($queue.Count) {
  $parent = $queue.Dequeue()
  if (!$visited.Add($parent)) { continue }
  $system = $parent.Split('/')[4].ToLowerInvariant()
  $file = Get-Item -LiteralPath (Join-Path $extract $parent)
  $zip = [IO.Compression.ZipFile]::OpenRead($file.FullName)
  try {
    $xml = Read-ContainerXml $zip ($file.BaseName+'.xml')
    foreach ($external in $xml.SelectNodes('//Child[@external="1"]')) {
      if ($external.name -match $pattern -and (Test-Path -LiteralPath (Join-Path $extract $external.name))) {
        $queue.Enqueue($external.name)
      }
    }
    $entries = $zip.Entries | Where-Object { $_.FullName -like '*/metadata/*/entitycomponentobjectmetadata.xml' }
    foreach ($entry in $entries) {
      $stream = $entry.Open()
      $buffer = [IO.MemoryStream]::new()
      try { $stream.CopyTo($buffer); $bytes = $buffer.ToArray() } finally { $stream.Dispose(); $buffer.Dispose() }
      if ([Text.Encoding]::ASCII.GetString($bytes) -notmatch $ids) { continue }
      $inputFile = Join-Path $Cache "candidate-$PID.cryxml"
      $xmlFile = Join-Path $Cache "candidate-$PID.xml"
      [IO.File]::WriteAllBytes($inputFile,$bytes)
      & $tool cryxml convert $inputFile $xmlFile | Out-Null
      if ($LASTEXITCODE) { throw "CryXML conversion failed for $($entry.FullName)" }
      $metadata = [xml](Get-Content -LiteralPath $xmlFile -Raw)
      foreach ($entity in $metadata.SelectNodes('//Entity[MissionLocation]')) {
        $template = $records[[string]$entity.MissionLocation.template]
        $mapId = [string]$entity.NavPoint.StarMapRecordGUID
        if (!$template) { continue }
        $guid = [string]$entity.CryGUID
        $children = if ($mapId) { $xml.SelectNodes("//Child[@starMapRecord='$mapId']") }
                   elseif ($guid) { $xml.SelectNodes("//Child[@guid='$guid' and @starMapRecord]") }
        foreach ($child in $children) {
          $mapId = $child.starMapRecord
          if (!$mapId -or $mapId -eq '00000000-0000-0000-0000-000000000000') { continue }
          [pscustomobject][ordered]@{
            build=$build; mission_location_template=$template; template_id=$entity.MissionLocation.template
            starmap_id=$mapId; place=$index[($system+'/'+$mapId)]; parent_container=$parent
            child_entity=$child.entityName; local_position_m=$child.pos; metadata_entry=$entry.FullName; system=$system
          }
        }
      }
    }
  } finally { $zip.Dispose() }
}
if (!$rows.Count) { throw 'Missing placements' }
$rows = @($rows | Sort-Object system,starmap_id,mission_location_template -Unique)
$rows | Sort-Object mission_location_template | ConvertTo-Csv -Delimiter ([char]9) -NoTypeInformation -UseQuotes AsNeeded |
  Set-Content -Encoding utf8NoBOM -LiteralPath $Output
Write-Output "Found $($rows.Count) distinct mission-template and star-map pairs in $($visited.Count) reachable containers."
