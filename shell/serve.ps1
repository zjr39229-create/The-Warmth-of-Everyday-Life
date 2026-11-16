# shell/serve.ps1 — 一条命令起静态服务并打开外壳
#
#   .\shell\serve.ps1                 # http://127.0.0.1:8134/shell/index.html
#   .\shell\serve.ps1 -Dev            # 带开发控制台（?dev=1）
#   .\shell\serve.ps1 -Port 8140 -NoOpen
#
# 说明：
#   · 必须以**仓库根目录**为静态根，shell 才能用 ../scenes/... 加载三幕并做同源探针。
#   · 端口自动避开 8123（第二幕 README 的默认端口）和 9876（Blender/视口后端）。
#   · 静态服务用 python -m http.server（无需 node），前台运行，Ctrl+C 结束。

param(
  [int]$Port = 8134,
  [switch]$Dev,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'

$shellDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $shellDir
$entry = Join-Path $shellDir 'index.html'

if (-not (Test-Path $entry)) {
  throw "找不到 $entry —— 请在仓库里运行本脚本。"
}
if (-not (Test-Path (Join-Path $root 'scenes\act1-phone\act1-scene\index.html'))) {
  throw "静态根 $root 下没有 scenes/，三幕会 404。请确认本脚本在 <repo>\shell\ 里。"
}

# ---- 找 python（优先 python，其次 py -3）
$pyExe = $null
$pyArgs = @()
$cmd = Get-Command python -ErrorAction SilentlyContinue
if ($cmd) {
  $pyExe = $cmd.Source
} else {
  $cmd = Get-Command py -ErrorAction SilentlyContinue
  if ($cmd) {
    $pyExe = $cmd.Source
    $pyArgs = @('-3')
  }
}
if (-not $pyExe) {
  throw "没有找到 python。装一个 Python 3，或手动执行：`n  cd `"$root`"`n  python -m http.server 8134"
}

# ---- 选端口：跳过保留端口，被占用就往后找
$reserved = @(8123, 9876)
function Test-PortOpen([int]$p) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $client.BeginConnect('127.0.0.1', $p, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(180, $false)
    if ($ok) { $client.EndConnect($iar); return $true }
    return $false
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

$chosen = $Port
$limit = $Port + 20
while ($chosen -lt $limit) {
  if ($reserved -contains $chosen) { $chosen++; continue }
  if (-not (Test-PortOpen $chosen)) { break }
  $chosen++
}
if ($chosen -ge $limit) {
  throw "端口 $Port..$($limit - 1) 都不可用，换一个 -Port。"
}

$qs = ''
if ($Dev) { $qs = '?dev=1' }
$url = "http://127.0.0.1:$chosen/shell/index.html$qs"

Write-Host ''
Write-Host '  缝合演出 · 外壳 v0.1' -ForegroundColor Green
Write-Host "  静态根 : $root"
Write-Host "  外壳   : $url"
Write-Host '  结束   : Ctrl+C'
Write-Host ''

if (-not $NoOpen) {
  Start-Process $url | Out-Null
}

$serverArgs = @()
$serverArgs += $pyArgs
$serverArgs += @('-m', 'http.server', "$chosen", '--bind', '127.0.0.1', '--directory', $root)
& $pyExe @serverArgs
