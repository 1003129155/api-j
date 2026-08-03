param(
  [Parameter(Mandatory=$true)][ValidateSet('openvsx','filesystem')][string]$Target,
  [string]$Repository,
  [string]$Token,
  [string]$Destination
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Vsix = Join-Path $Root 'api-j-agent\api-j-win32-x64.vsix'
if (-not (Test-Path -LiteralPath $Vsix -PathType Leaf)) { throw 'PUBLISH_ARTIFACT_MISSING: package the VSIX first' }
if ($Target -eq 'filesystem') {
  if (-not $Destination) { throw 'PUBLISH_DESTINATION_REQUIRED: supply the internal software-center drop directory' }
  $ResolvedParent = (Resolve-Path (Split-Path -Parent $Destination)).Path
  New-Item -ItemType Directory -Path $Destination -Force | Out-Null
  Copy-Item -LiteralPath $Vsix -Destination $Destination -Force
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'release-manifest.json') -Destination $Destination -Force
  Write-Output "Published internal release to $Destination"
  exit 0
}
if (-not $Repository -or -not $Token) { throw 'PUBLISH_CREDENTIALS_REQUIRED: supply the internal OpenVSX-compatible repository URL and token' }
& npx.cmd ovsx publish $Vsix --registryUrl $Repository --pat $Token
if ($LASTEXITCODE -ne 0) { throw "PUBLISH_FAILED: ovsx exited $LASTEXITCODE" }
