$ErrorActionPreference = 'Stop'
$assetRoot = Split-Path $PSScriptRoot -Parent
$blenderExe = 'D:/Program Files/Blender Foundation/Blender 5.0/blender.exe'
foreach ($job in @('make_bowl','build_food','verify_food_roundtrip')) {
    & $blenderExe -b --factory-startup --python-exit-code 1 -P "$PSScriptRoot/$job.py" *> "$assetRoot/report/$job-matte.log"
    if ($LASTEXITCODE -ne 0) { throw "$job failed" }
}
python "$PSScriptRoot/audit_food.py"
if ($LASTEXITCODE -ne 0) { throw 'Export audit failed' }
python "$PSScriptRoot/audit_bowl_material.py"
if ($LASTEXITCODE -ne 0) { throw 'Material audit failed' }
python "$PSScriptRoot/package_food.py"
if ($LASTEXITCODE -ne 0) { throw 'Packaging failed' }
