# Dot-source from the fixed task wrappers. Native tools never allocate a console.
function Invoke-KuviBackupNode {
  param(
    [Parameter(Mandatory=$true)][ValidateSet('backup-pull.mjs','backup-observer.mjs')][string]$ScriptName,
    [Parameter(Mandatory=$true)][ValidateSet('pull-config.json','nas-pull-config.json','monitor-config.json')][string]$ConfigName,
    [int]$TimeoutSeconds=1100
  )
  $kuviInfo=[Diagnostics.ProcessStartInfo]::new()
  $kuviInfo.FileName=Join-Path $env:ProgramFiles 'nodejs\node.exe'
  $kuviInfo.Arguments='"'+(Join-Path $PSScriptRoot $ScriptName)+'" "'+(Join-Path $PSScriptRoot $ConfigName)+'"'
  $kuviInfo.UseShellExecute=$false
  $kuviInfo.CreateNoWindow=$true
  $kuviInfo.WindowStyle=[Diagnostics.ProcessWindowStyle]::Hidden
  $kuviInfo.RedirectStandardInput=$true
  $kuviInfo.RedirectStandardOutput=$true
  $kuviInfo.RedirectStandardError=$true
  $kuviProcess=[Diagnostics.Process]::Start($kuviInfo)
  try {
    $kuviOutput=$kuviProcess.StandardOutput.ReadToEndAsync()
    $kuviError=$kuviProcess.StandardError.ReadToEndAsync()
    $kuviProcess.StandardInput.Close()
    if(-not $kuviProcess.WaitForExit($TimeoutSeconds*1000)){$kuviProcess.Kill();throw 'Background backup operation timed out.'}
    return [pscustomobject]@{ExitCode=$kuviProcess.ExitCode;Output=$kuviOutput.GetAwaiter().GetResult()}
  } finally { $kuviProcess.Dispose() }
}
