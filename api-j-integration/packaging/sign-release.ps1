param(
  [Parameter(Mandatory=$true)][string]$CertificateThumbprint,
  [string]$TimestampUrl,
  [switch]$VerifyOnly
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Files = @(
  (Join-Path $Root 'api-j-agent\resources\runtime\win32-x64\api-j-cli.exe'),
  (Join-Path $Root 'api-j-desktop\packages\bruno-electron\out\api-j.exe')
)
$Vsix = Join-Path $Root 'api-j-agent\api-j-win32-x64.vsix'
$VsixSignature = "$Vsix.p7s"
$Certificate = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object Thumbprint -eq $CertificateThumbprint
if (-not $Certificate -or -not $Certificate.HasPrivateKey) { throw 'SIGNING_CERTIFICATE_UNAVAILABLE: an installed code-signing certificate with a private key is required' }
foreach ($File in $Files) {
  if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { throw "SIGNING_ARTIFACT_MISSING: $File" }
  if (-not $VerifyOnly) {
    $Args = @{ FilePath = $File; Certificate = $Certificate; HashAlgorithm = 'SHA256'; IncludeChain = 'All' }
    if ($TimestampUrl) { $Args.TimestampServer = $TimestampUrl }
    $Result = Set-AuthenticodeSignature @Args
    if ($Result.Status -notin @('Valid', 'UnknownError')) { throw "SIGNING_FAILED: $File ($($Result.Status))" }
  }
  $Status = Get-AuthenticodeSignature -LiteralPath $File
  if ($Status.Status -ne 'Valid') { throw "SIGNATURE_INVALID: $File ($($Status.Status))" }
}
if (-not (Test-Path -LiteralPath $Vsix -PathType Leaf)) { throw "SIGNING_ARTIFACT_MISSING: $Vsix" }
Add-Type -AssemblyName System.Security.Cryptography.Pkcs
if (-not $VerifyOnly) {
  $Content = [System.Security.Cryptography.Pkcs.ContentInfo]::new([IO.File]::ReadAllBytes($Vsix))
  $Cms = [System.Security.Cryptography.Pkcs.SignedCms]::new($Content, $true)
  $Signer = [System.Security.Cryptography.Pkcs.CmsSigner]::new($Certificate)
  $Signer.IncludeOption = [System.Security.Cryptography.X509Certificates.X509IncludeOption]::WholeChain
  $Cms.ComputeSignature($Signer)
  [IO.File]::WriteAllBytes($VsixSignature, $Cms.Encode())
}
if (-not (Test-Path -LiteralPath $VsixSignature -PathType Leaf)) { throw 'VSIX_SIGNATURE_MISSING: detached CMS signature is required' }
$VerifyContent = [System.Security.Cryptography.Pkcs.ContentInfo]::new([IO.File]::ReadAllBytes($Vsix))
$VerifyCms = [System.Security.Cryptography.Pkcs.SignedCms]::new($VerifyContent, $true)
$VerifyCms.Decode([IO.File]::ReadAllBytes($VsixSignature))
$VerifyCms.CheckSignature($true)
Write-Output 'Optional signatures verified for CLI, desktop executable, and VSIX detached CMS.'
