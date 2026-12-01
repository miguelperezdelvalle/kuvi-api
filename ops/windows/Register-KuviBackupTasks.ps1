param([switch]$VerifyOnly,[switch]$MigrateExisting)
$ErrorActionPreference='Stop'
$kuviRoot=$PSScriptRoot
foreach($kuviRequired in @('monitor-config.json','Invoke-KuviBackupWatch.ps1','Invoke-KuviBackupPull.ps1','Invoke-KuviBackupNode.ps1','KuviBackupTask.exe')){
  if(-not (Test-Path -LiteralPath (Join-Path $kuviRoot $kuviRequired) -PathType Leaf)){throw 'Install scripts and private configurations in the operator backup folder first.'}
}
$kuviMonitorConfig=Get-Content -LiteralPath (Join-Path $kuviRoot 'monitor-config.json') -Raw | ConvertFrom-Json
$kuviDirectNas=$kuviMonitorConfig.nasMode -eq 'server-direct'
if(-not $kuviDirectNas){
  foreach($kuviRequired in @('nas-pull-config.json','Invoke-KuviBackupNasPull.ps1')){
    if(-not (Test-Path -LiteralPath (Join-Path $kuviRoot $kuviRequired) -PathType Leaf)){throw 'Install private NAS pull configuration and script first.'}
  }
}
$kuviUser=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$kuviExecutable=Join-Path $kuviRoot 'KuviBackupTask.exe'
$kuviPrincipal=New-ScheduledTaskPrincipal -UserId $kuviUser -LogonType Interactive -RunLevel Limited
$kuviDefinitions=@(
  @{Name='Kuvi-DatabaseBackup-Pull';Script='Invoke-KuviBackupPull.ps1';Mode='pull';Minute=32;Limit=20;Network=$true;Hours=1;Logon=$true},
  @{Name='Kuvi-DatabaseBackup-NasPull';Script='Invoke-KuviBackupNasPull.ps1';Mode='nas-pull';Minute=38;Limit=20;Network=$true;Hours=12;Hour=3;Logon=$false},
  @{Name='Kuvi-DatabaseBackup-Watch';Script='Invoke-KuviBackupWatch.ps1';Mode='watch';Minute=45;Limit=5;Network=$false;Hours=1;Logon=$true}
)
foreach($kuviDefinition in $kuviDefinitions){
  if($kuviDefinition.Name -eq 'Kuvi-DatabaseBackup-Pull' -and $kuviMonitorConfig.enablePcPull -eq $false){
    $kuviRetired=Get-ScheduledTask -TaskName $kuviDefinition.Name -ErrorAction SilentlyContinue
    if($kuviRetired -and $kuviRetired.State -ne 'Disabled'){throw 'Disable the optional PC pull task to match the operator configuration.'}
    Write-Output 'Optional PC backup pull is disabled by operator preference.'
    continue
  }
  if($kuviDirectNas -and $kuviDefinition.Name -eq 'Kuvi-DatabaseBackup-NasPull'){
    $kuviRetired=Get-ScheduledTask -TaskName $kuviDefinition.Name -ErrorAction SilentlyContinue
    if($kuviRetired -and $kuviRetired.State -ne 'Disabled'){throw 'Disable the Windows NAS transfer after verifying the direct server copy.'}
    Write-Output 'NAS transfer runs directly on Ubuntu; Windows NAS task is retired.'
    continue
  }
  $kuviArgument=$kuviDefinition.Mode
  $kuviExisting=Get-ScheduledTask -TaskName $kuviDefinition.Name -ErrorAction SilentlyContinue
  if($kuviExisting){
    if($kuviExisting.Actions.Count -ne 1 -or $kuviExisting.Principal.RunLevel -ne 'Limited' -or $kuviExisting.Principal.LogonType -ne 'Interactive'){throw 'Existing task differs from expected privileges; review it before changing anything.'}
    if($kuviExisting.Actions[0].Execute -ne $kuviExecutable -or $kuviExisting.Actions[0].Arguments -ne $kuviArgument){
      $kuviLegacyArgument='-NoProfile -NonInteractive -WindowStyle Hidden -File "'+(Join-Path $kuviRoot $kuviDefinition.Script)+'"'
      $kuviLegacyName=Split-Path -Leaf $kuviExisting.Actions[0].Execute
      if($VerifyOnly -or -not $MigrateExisting -or $kuviLegacyName -notin @('powershell.exe','pwsh.exe') -or $kuviExisting.Actions[0].Arguments -ne $kuviLegacyArgument){throw 'Task action requires explicit migration or review.'}
      $kuviBackup=Join-Path $kuviRoot ('task-before-silent-'+$kuviDefinition.Mode+'-'+[Guid]::NewGuid().ToString('N')+'.xml')
      [IO.File]::WriteAllText($kuviBackup,(Export-ScheduledTask -TaskName $kuviDefinition.Name))
      $kuviAction=New-ScheduledTaskAction -Execute $kuviExecutable -Argument $kuviArgument
      Set-ScheduledTask -TaskName $kuviDefinition.Name -Action $kuviAction | Out-Null
      Write-Output ($kuviDefinition.Name+': migrated to a console-free launcher; schedule preserved')
      continue
    }
    Write-Output ($kuviDefinition.Name+': existing task verified')
    continue
  }
  if($VerifyOnly){throw 'Expected backup task is missing.'}
  $kuviNow=Get-Date
  $kuviHour=if($kuviDefinition.ContainsKey('Hour')){$kuviDefinition.Hour}else{$kuviNow.Hour}
  $kuviAt=$kuviNow.Date.AddHours($kuviHour).AddMinutes($kuviDefinition.Minute)
  while($kuviAt -le $kuviNow){$kuviAt=$kuviAt.AddHours($kuviDefinition.Hours)}
  $kuviTriggers=@((New-ScheduledTaskTrigger -Once -At $kuviAt -RepetitionInterval (New-TimeSpan -Hours $kuviDefinition.Hours)))
  if($kuviDefinition.Logon){$kuviTriggers+=(New-ScheduledTaskTrigger -AtLogOn -User $kuviUser)}
  $kuviSettings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes $kuviDefinition.Limit) -RunOnlyIfNetworkAvailable:$kuviDefinition.Network
  $kuviAction=New-ScheduledTaskAction -Execute $kuviExecutable -Argument $kuviArgument
  Register-ScheduledTask -TaskName $kuviDefinition.Name -Action $kuviAction -Trigger $kuviTriggers -Principal $kuviPrincipal -Settings $kuviSettings -Description 'Kuvi encrypted backup transfer or independent local observer. No credentials in task arguments.' | Out-Null
  Write-Output ($kuviDefinition.Name+': registered')
}
