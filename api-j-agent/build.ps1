<#
.SYNOPSIS
    api-J Agent 一键打包工具

.DESCRIPTION
    依次执行完整构建流水线并产出 VSIX：
        npm ci -> compile -> build:resources(api-j-cli.exe) -> build:extension
        -> test -> verify:cli -> verify:mcp -> vsce package
    最终产物统一复制到 release/ 目录（默认），文件名带版本号和构建时间。

.PARAMETER SkipInstall
    跳过 `npm ci`（适用于 node_modules 已就绪的快速构建）。

.PARAMETER SkipTests
    跳过单元测试、verify:cli、verify:mcp，仅做编译+打包（快速出包）。

.PARAMETER CopyHelper
    同时把依赖的 vs-apifox-helper VSIX 复制到输出目录，便于一起分发。

.PARAMETER OutputDir
    产物输出目录（相对项目根目录），默认 release。

.PARAMETER KeepTimestamp
    默认文件名只带版本号（api-j-agent-<version>.vsix）；
    加上此开关后文件名带构建时间戳。

.EXAMPLE
    .\build.ps1                          # 完整流水线
    .\build.ps1 -SkipInstall             # 跳过依赖安装
    .\build.ps1 -SkipTests               # 快速打包（跳过测试与验证）
    .\build.ps1 -CopyHelper -OutputDir dist-out
#>
[CmdletBinding()]
param(
    [switch]$SkipInstall,
    [switch]$SkipTests,
    [switch]$CopyHelper,
    [string]$OutputDir = "release",
    [switch]$KeepTimestamp
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$Root = $PSScriptRoot
$OutputDirAbs = [System.IO.Path]::GetFullPath((Join-Path $Root $OutputDir))

# ---------- 前置检查 ----------
foreach ($cmd in @('npm')) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        Write-Host "[错误] 未找到命令: $cmd，请先安装 Node.js / npm" -ForegroundColor Red
        exit 1
    }
}

if (-not (Test-Path (Join-Path $Root 'package.json'))) {
    Write-Host "[错误] 找不到 package.json，请确认在项目根目录运行" -ForegroundColor Red
    exit 1
}

# ---------- 工具函数 ----------
function Invoke-Step {
    param(
        [string]$Name,
        [scriptblock]$Body
    )
    Write-Host ""
    Write-Host ('=' * 60) -ForegroundColor Cyan
    Write-Host ("  [STEP] " + $Name) -ForegroundColor Cyan
    Write-Host ('=' * 60) -ForegroundColor Cyan
    & $Body
    if ($LASTEXITCODE -ne 0) {
        throw "步骤失败: $Name (exit code $LASTEXITCODE)"
    }
}

$Version = (Get-Content (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json).version
$Timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$StartTime = Get-Date

Write-Host ""
Write-Host "api-J Agent 一键打包开始" -ForegroundColor Green
Write-Host ("版本: {0}   时间戳: {1}" -f $Version, $Timestamp) -ForegroundColor Green
Write-Host ("输出目录: {0}" -f $OutputDirAbs) -ForegroundColor Green

Push-Location $Root
try {
    # ---------- 1. 安装依赖 ----------
    if ($SkipInstall) {
        Write-Host ""
        Write-Host "[跳过] npm ci（-SkipInstall）" -ForegroundColor Yellow
    }
    else {
        Invoke-Step '安装依赖 (npm ci)' { & npm.cmd ci }
    }

    # ---------- 2. 编译 ----------
    Invoke-Step '编译 TypeScript (tsc)' { & npm.cmd run compile }

    # ---------- 3. 构建 CLI 可执行文件 ----------
    Invoke-Step '构建 CLI 可执行文件 (api-j-cli.exe)' { & npm.cmd run build:resources }

    # ---------- 4. 构建扩展 bundle ----------
    Invoke-Step '构建扩展 bundle (esbuild)' { & npm.cmd run build:extension }

    # ---------- 5. 测试与验证 ----------
    if ($SkipTests) {
        Write-Host ""
        Write-Host "[跳过] 单元测试与 CLI/MCP 验证（-SkipTests）" -ForegroundColor Yellow
    }
    else {
        Invoke-Step '运行单元测试' { & npm.cmd test }
        Invoke-Step '验证 CLI (verify:cli)' { & npm.cmd run verify:cli }
        Invoke-Step '验证 MCP (verify:mcp)' { & npm.cmd run verify:mcp }
    }

    # ---------- 6. 打包 VSIX ----------
    Invoke-Step '打包 VSIX (vsce package)' { & npm.cmd run package }

    # ---------- 7. 汇总产物 ----------
    $RawVsix = Join-Path $Root 'api-j-win32-x64.vsix'
    if (-not (Test-Path $RawVsix)) {
        throw "未找到打包产物: $RawVsix"
    }

    New-Item -ItemType Directory -Path $OutputDirAbs -Force | Out-Null

    $stamp = if ($KeepTimestamp) { "-$Timestamp" } else { "" }
    $FinalName = "api-j-agent-$Version$stamp.vsix"
    $FinalPath = Join-Path $OutputDirAbs $FinalName
    Copy-Item $RawVsix $FinalPath -Force
    Remove-Item $RawVsix -Force

    $Results = @()
    $Results += [pscustomobject]@{
        Name = $FinalName
        Size = ('{0:N1} MB' -f ((Get-Item $FinalPath).Length / 1MB))
        Path = $FinalPath
    }

    if ($CopyHelper) {
        $Helper = Join-Path $Root 'vs-apifox-helper-3.0.2.vsix'
        if (Test-Path $Helper) {
            $HelperDest = Join-Path $OutputDirAbs (Split-Path $Helper -Leaf)
            Copy-Item $Helper $HelperDest -Force
            $Results += [pscustomobject]@{
                Name = (Split-Path $Helper -Leaf)
                Size = ('{0:N1} MB' -f ((Get-Item $HelperDest).Length / 1MB))
                Path = $HelperDest
            }
        }
        else {
            Write-Host ""
            Write-Host "[警告] 未找到 $Helper，跳过复制" -ForegroundColor Yellow
        }
    }

    # ---------- 8. 完成 ----------
    $Elapsed = (Get-Date) - $StartTime
    Write-Host ""
    Write-Host ('=' * 60) -ForegroundColor Green
    Write-Host "  打包完成！" -ForegroundColor Green
    Write-Host ("  总耗时: {0:N1} 秒" -f $Elapsed.TotalSeconds) -ForegroundColor Green
    Write-Host ('=' * 60) -ForegroundColor Green
    $Results | Format-Table -AutoSize Name, Size, Path
}
finally {
    Pop-Location
}
