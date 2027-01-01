$ErrorActionPreference = 'Stop'
$arch = $env:PUER_ARCH
if ($arch -notin @('x64','ia32','arm64')) { throw 'Unexpected target CPU' }
$cpu = @{x64='x64';ia32='x86';arm64='arm64'}[$arch]
$machine = @{x64=0x8664;ia32=0x14c;arm64=0xaa64}[$arch]
$installer = Get-Item -LiteralPath "dist/Puer-0.6.5-Windows-$cpu.exe"
$target = Join-Path $env:RUNNER_TEMP 'PuerInstall'
if (Test-Path $target) { throw 'Test installation directory already exists' }
function Invoke-DesktopCheck([string] $Executable, [string] $Parameters, [int] $Seconds, [string] $ExpectedImage = "") {
  Write-Host "Launching $(Split-Path $Executable -Leaf) for verification"
  if ($ExpectedImage) {
    # Ask the Windows shell to open the shortcut itself. Its actual process must
    # resolve to the verified binary, even if automation returned a short path.
    $start = [System.Diagnostics.ProcessStartInfo]::new()
    $start.UseShellExecute = $true
    $start.FileName = $Executable
    $start.Arguments = $Parameters
    $child = [System.Diagnostics.Process]::Start($start)
    if (-not $child) { throw 'The Start Menu entry did not start the client' }
    # Read the process image through Win32 rather than the first loaded
    # module, which may describe a compatibility layer on another architecture.
    $buffer = [Text.StringBuilder]::new(32768)
    [uint32]$length = $buffer.Capacity
    if (-not [PuerProcessImage]::QueryFullProcessImageNameW($child.Handle, 0, $buffer, [ref]$length)) { throw 'Cannot read the running application path' }
    $observed = $buffer.ToString()
    $firstModule = try { $child.MainModule.FileName } catch { '' }
    Write-Host "Process identity, first module is image=$($firstModule -eq $observed) first module DLL=$($firstModule -like '*.dll')"

    if (-not $observed) { throw 'Could not establish the running image' }
    node -e "const fs=require('node:fs');const [a,b]=process.argv.slice(1).map(f=>fs.realpathSync.native(f).toLowerCase());if(a!==b) process.exit(1)" $observed $ExpectedImage | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Start Menu launched a different executable' }
    Write-Host 'PASS Start Menu launched the exact installed image'
  } else {
    $child = Start-Process -FilePath $Executable -ArgumentList $Parameters -PassThru
  }
  Write-Host "Process started with ID $($child.Id)"
  if (-not $child.WaitForExit(1000 * $Seconds)) { throw 'Timed out waiting for the installer or UI verification' }
  if ($child.ExitCode -ne 0) { throw "Application check exited with $($child.ExitCode)" }
  Write-Host "Process exited successfully"
  return $child.Id
}
$mode = $env:PUER_FROM_064
$normal = '/S /currentuser'
$custom = "/S /currentuser /D=$target"
$programsBase = Join-Path $env:LOCALAPPDATA 'Programs'
$default = Join-Path $programsBase 'puer'
if ($mode -in @('default','custom','fresh')) {
  if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Use an isolated hosted runner' }
  if (Test-Path -LiteralPath $default) { throw 'Unexpected existing installation' }
  if ($mode -eq 'fresh') { $target = $default }
}
if ($mode -in @('default','custom')) {
  $pinned = @{x64='adc772929ea058764f6b9014b268b027c0d2c809ae1d4e5ef66b406f533dd8ca';arm64='627529b4ac6ff1ab2aacd237648410e85f46385a9589a0487e3f0692a714d463';x86='47b5ffcf8f3089e9c51e5a14050060613b29b652f65fb9593f07c5ce0041b19e'}
  $name = "Puer-0.6.4-Windows-$cpu.exe"
  $old = Join-Path $env:RUNNER_TEMP $name
  Invoke-WebRequest -Uri "https://github.com/shengbomax/puer/releases/download/0.6.4/$name" -OutFile $old -MaximumRetryCount 3 -RetryIntervalSec 4
  if ((Get-FileHash -LiteralPath $old -Algorithm SHA256).Hash -ne $pinned[$cpu]) { throw 'Wrong 0.6.4 installer' }
  $params = if ($mode -eq 'default') { $normal } else { $custom }
  $null = Invoke-DesktopCheck $old $params 180
  if ($mode -eq 'default') {
    $matchesFound = @(Get-ChildItem -LiteralPath $programsBase -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName '普尔查.exe') })
    if ($matchesFound.Count -ne 1) { throw 'Expected one previous installation' }
    $target = $matchesFound[0].FullName
  }
  $appFile = Get-Item -LiteralPath (Join-Path $target '普尔查.exe')
  if ($appFile.VersionInfo.ProductVersion -notlike '0.6.4*') { throw 'Expected previous edition' }
  Write-Host "PASS earlier $cpu installation, $mode directory"
}
# Intentionally omit /D on upgrades. The installer must find the existing directory.
$parameters = if ($mode -in @('default','custom','fresh')) { $normal } else { $custom }
$null = Invoke-DesktopCheck $installer.FullName $parameters 180
$programs = @(Get-ChildItem -LiteralPath $target -File -Filter '*.exe' | Where-Object { $_.Name -notmatch '^Uninstall' })
if ($programs.Count -ne 1) { throw 'Expected exactly one installed application' }
$binary = $programs[0]
if ($binary.Name -ne '普尔查.exe') { throw 'Expected the new application name' }
if ($binary.VersionInfo.ProductVersion -notlike '0.6.5*' -or $binary.VersionInfo.ProductName -ne '普尔查') { throw 'Wrong Windows identity or version' }
if ($mode -in @('default','custom','fresh')) {
  if ($target -ne $default -and (Test-Path -LiteralPath (Join-Path $default '普尔查.exe'))) { throw 'Unexpected second installation' }
  $link = Join-Path ([Environment]::GetFolderPath('Programs')) '普尔查.lnk'
  if (-not (Test-Path -LiteralPath $link)) { throw 'Missing Start Menu entry' }
  Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class PuerProcessImage {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true, SetLastError=true)]
  public static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder path, ref uint size);
}
'@
  $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
  $reported = [string] $shortcut.TargetPath
  $alias = $reported -match '~[0-9]'
  $lossy = $reported.Contains('?')
  $nameExact = $reported -eq $binary.FullName
  $resolved = (New-Object -ComObject Shell.Application).NameSpace((Split-Path $link)).ParseName('普尔查.lnk').ExtendedProperty('System.Link.TargetParsingPath')
  $shellExact = $resolved -eq $binary.FullName
  if (-not $shellExact) { throw 'Windows Shell resolved a different shortcut target' }
  Write-Host "Windows shortcut metadata, path exact=$nameExact short=$alias lossy=$lossy empty=$(-not $reported) unicodeName=$($reported.EndsWith('普尔查.exe')) shellExact=$shellExact"
  Write-Host "PASS Windows $cpu $mode location, version, executable and Start Menu entry"
}
# A new verification root keeps a reused PID from matching stale evidence.
$proofRoot = [IO.Directory]::CreateTempSubdirectory('PuerChecks-').FullName
$env:TEMP = $proofRoot
$env:TMP = $proofRoot
function Read-Verification([string] $Filename) {
  $files = @(Get-ChildItem -LiteralPath $proofRoot -Directory -Filter 'PuerAccountQA-*' |
    Where-Object { -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
    ForEach-Object { Get-ChildItem -LiteralPath $_.FullName -File -Filter $Filename } |
    Where-Object { $_.Name -ceq $Filename -and $_.Length -lt 65536 -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) })
  if ($files.Count -ne 1) { throw 'Missing or ambiguous verification record' }
  return (Get-Content -LiteralPath $files[0].FullName -Raw | ConvertFrom-Json)
}
$bytes = [IO.File]::ReadAllBytes($binary.FullName)
$offset = [BitConverter]::ToInt32($bytes, 0x3c)
if ([BitConverter]::ToUInt16($bytes,$offset + 4) -ne $machine) { throw 'Installed CPU mismatch' }
if ($mode -in @('default','fresh','custom')) {
  $processID = Invoke-DesktopCheck $link '--verify-ui' 100 $binary.FullName
} else {
  $processID = Invoke-DesktopCheck $binary.FullName '--verify-ui' 100
}
$proof = Read-Verification "Puer-verification-$processID.json"
if ($proof.version -ne '0.6.5' -or $proof.arch -ne $arch -or $proof.platform -ne 'win32') { throw 'Wrong version or platform' }
foreach ($name in @('public-markup','first-run','skip','keyword-only','multi-term','preview-intent','save-to-list','simulated-deepseek','report','update-intent','renderer-isolation','packaged-resources','five-default-sources','masked-preview','studio-isolation','project-save','selection-capture','report-anchors','project-reopen',
  'provider-icons','antigravity-login-guide','gemini-api-option','antigravity-recheck','simulated-antigravity','simulated-antigravity-report',
  'two-query-modes','phone-consent','ip-chain','private-report','private-revoke','privacy-local','privacy-mixed-row','privacy-dedup','privacy-file','privacy-revoke','privacy-project-isolation','scholar-offline',
  'privacy-comparison','owner-report','progressive-results','retry-source','connection-timeline','no-legacy-ip-request','process-counters')) {
  if ($name -notin $proof.checks) { throw "Missing test $name" }
  Write-Output "PASS installed $name"
}
$accountPid = Invoke-DesktopCheck $binary.FullName '--verify-cloud-ui' 100
$accountProof = Read-Verification "Puer-account-$accountPid.json"
if ($accountProof.version -ne '0.6.5' -or $accountProof.arch -ne $arch -or $accountProof.platform -ne 'win32') { throw 'Account page version mismatch' }
foreach ($name in @('cloud-start','isolated-account','no-local-code','register','bilingual-account','guest-capabilities','guest-ipc','bilingual-home','no-guest-project','dpapi-roundtrip')) {
  if ($name -notin $accountProof.checks) { throw "Missing test $name" }
  Write-Output "PASS installed $name"
}
$hash = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
Write-Output "Verified installed Windows $cpu $($proof.version)"
Write-Output "Windows package SHA256 $hash"
"hash=$hash" >> $env:GITHUB_OUTPUT

Push-Location -LiteralPath $target
try { node (Join-Path $PSScriptRoot 'public-package.cjs') }
finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw 'Installed resources check failed' }
if ($env:GITHUB_ACTIONS -eq 'true' -and $env:PUER_VERIFY_UNINSTALL -eq '1') {
  # Only on the disposable hosted runner. Never operate on an existing profile.
  $profileDir = Join-Path $env:APPDATA 'PuerDesktop'
  if (Test-Path -LiteralPath $profileDir) { throw 'Refusing to modify a preexisting profile' }
  $loginDir = Join-Path $profileDir 'Login'
  $projectsDir = Join-Path $profileDir 'Projects'
  New-Item -ItemType Directory -Path $loginDir,$projectsDir -Force | Out-Null
  $testLogin = Join-Path $loginDir 'desktop.bin'
  $testProject = Join-Path $projectsDir 'preserve-me.txt'
  Set-Content -LiteralPath $testLogin -Value 'mock-dpapi-file'
  Set-Content -LiteralPath $testProject -Value 'local-only'
  $null = Invoke-DesktopCheck $installer.FullName "/S /currentuser /D=$target" 180
  if ((Get-Content -LiteralPath $testLogin -Raw).Trim() -ne 'mock-dpapi-file') { throw 'Reinstall erased the saved login' }
  Write-Output 'PASS Windows in-place reinstall preserves login'
  $uninstaller = @(Get-ChildItem -LiteralPath $target -File -Filter 'Uninstall*.exe')
  if ($uninstaller.Count -ne 1) { throw 'Expected a single Windows uninstaller' }
  $null = Invoke-DesktopCheck $uninstaller[0].FullName '/S /currentuser' 100
  for ($i = 0; $i -lt 60 -and ((Test-Path -LiteralPath $testLogin) -or (Test-Path -LiteralPath $binary.FullName)); $i++) {
    Start-Sleep -Seconds 1
  }
  if ((Test-Path -LiteralPath $testLogin) -or (Test-Path -LiteralPath $binary.FullName)) { throw 'Uninstall did not clear login and binary' }
  if ((Get-Content -LiteralPath $testProject -Raw).Trim() -ne 'local-only') { throw 'Uninstall touched local projects' }
  Write-Output 'PASS Windows uninstall forgets login and preserves local projects'
}
