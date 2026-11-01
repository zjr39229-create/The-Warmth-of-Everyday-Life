# Runs the local SHARP checkpoint over each main photograph.
# Prerequisite (from the workspace instructions):
#   conda activate sharp
#   sharp predict -i <in> -o <out> -c <model>
# Model used here: C:\DevTools\sharp\sharp_2572gikvuh.pt

$ErrorActionPreference = "Stop"
$env:Path = "C:\DevTools\Miniconda3;C:\DevTools\Miniconda3\Scripts;C:\DevTools\Miniconda3\Library\bin;" + $env:Path

$root   = Split-Path -Parent $PSScriptRoot
$raw    = Join-Path $root "..\build\raw"
$sharp  = Join-Path $root "..\build\sharp"
$model  = "C:\DevTools\sharp\sharp_2572gikvuh.pt"

$names = @(
  "chongqing_shancheng",
  "chengdu_yulin",
  "changsha_taiping",
  "xian_huimin",
  "guangzhou_enning"
)

foreach ($n in $names) {
  $src = Join-Path $raw "$n.png"
  if (-not (Test-Path $src)) { throw "missing input: $src" }
  Write-Host "=== SHARP $n ==="
  conda run -n sharp sharp predict -i $src -o (Join-Path $sharp $n) -c $model --no-render
}

Get-ChildItem $sharp -Recurse -Filter *.ply | Select-Object FullName, Length
