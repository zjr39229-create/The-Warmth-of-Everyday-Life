param([string]$Blender = 'D:\Program Files\Blender Foundation\Blender 5.0\blender.exe')
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Blender)) {
    $Blender = (Get-Command blender -ErrorAction Stop).Source
}
& $Blender --factory-startup --python (Join-Path $PSScriptRoot 'play_glb.py')
