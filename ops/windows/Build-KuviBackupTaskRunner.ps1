$ErrorActionPreference='Stop'
$kuviAncestor=[IO.DirectoryInfo]::new($PSScriptRoot)
while($kuviAncestor){
  if(Test-Path -LiteralPath (Join-Path $kuviAncestor.FullName '.git')){throw 'Install the runner sources in the private operator folder before compiling; binaries are not created in Git checkouts.'}
  $kuviAncestor=$kuviAncestor.Parent
}
$kuviCompiler=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$kuviSource=Join-Path $PSScriptRoot 'KuviBackupTask.cs'
if(-not (Test-Path -LiteralPath $kuviCompiler) -or -not (Test-Path -LiteralPath $kuviSource)){throw 'Windows .NET Framework compiler or task runner source is unavailable.'}
$kuviTemporary=Join-Path $PSScriptRoot ('runner-build-'+[Guid]::NewGuid().ToString('N')+'.exe')
$kuviTarget=Join-Path $PSScriptRoot 'KuviBackupTask.exe'
$kuviInfo=[Diagnostics.ProcessStartInfo]::new()
$kuviInfo.FileName=$kuviCompiler
$kuviInfo.Arguments='/nologo /target:winexe /optimize+ /out:"'+$kuviTemporary+'" "'+$kuviSource+'"'
$kuviInfo.UseShellExecute=$false
$kuviInfo.CreateNoWindow=$true
$kuviInfo.RedirectStandardOutput=$true
$kuviInfo.RedirectStandardError=$true
$kuviProcess=[Diagnostics.Process]::Start($kuviInfo)
try{
  $kuviOut=$kuviProcess.StandardOutput.ReadToEndAsync()
  $kuviErr=$kuviProcess.StandardError.ReadToEndAsync()
  if(-not $kuviProcess.WaitForExit(30000)){$kuviProcess.Kill();throw 'Task runner compilation timed out.'}
  if($kuviProcess.ExitCode -ne 0){throw 'Task runner compilation failed.'}
  Move-Item -LiteralPath $kuviTemporary -Destination $kuviTarget -Force
  Write-Output 'Windows GUI task runner built successfully.'
}finally{
  $kuviProcess.Dispose()
  if(Test-Path -LiteralPath $kuviTemporary){Remove-Item -LiteralPath $kuviTemporary}
}
