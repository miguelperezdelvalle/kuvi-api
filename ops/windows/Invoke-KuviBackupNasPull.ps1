$ErrorActionPreference='Stop'
$kuviRoot=$PSScriptRoot
$kuviExit=1
$kuviStatus=@{at=[DateTime]::UtcNow.ToString('o');ok=$false;code='NAS_PULL_FAILED'}
try{
  . "$kuviRoot\Invoke-KuviBackupNode.ps1"
  $kuviRun=Invoke-KuviBackupNode -ScriptName backup-pull.mjs -ConfigName nas-pull-config.json
  $kuviExit=$kuviRun.ExitCode
  $kuviResult=$kuviRun.Output | ConvertFrom-Json
  if($kuviExit -eq 0 -and $kuviResult.ok -eq $true){$kuviStatus=@{at=[DateTime]::UtcNow.ToString('o');ok=$true;verified=$kuviResult.verified;copied=$kuviResult.copied}}
}catch{$kuviExit=1}
[IO.File]::WriteAllText("$kuviRoot\last-nas-pull.json",($kuviStatus | ConvertTo-Json -Compress))
Write-Output ($kuviStatus | ConvertTo-Json -Compress)
exit $kuviExit
