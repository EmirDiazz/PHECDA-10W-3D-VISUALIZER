# Activa o desactiva el inicio del taller al entrar a Windows, con un acceso directo del usuario.
$ErrorActionPreference = 'Stop'
$acceso = Join-Path ([Environment]::GetFolderPath('Startup')) 'Phecda 3D.lnk'
if (Test-Path $acceso) {
  Remove-Item $acceso
  Write-Host 'Listo: el taller ya no se abre solo al iniciar Windows.'
} else {
  $nodo = Join-Path $env:ProgramFiles 'nodejs\node.exe'
  if (-not (Test-Path $nodo)) { $nodo = (Get-Command node.exe).Source }
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut($acceso)
  $lnk.TargetPath = $nodo
  $lnk.Arguments = '"' + (Join-Path $PSScriptRoot 'taller.mjs') + '"'
  $lnk.WorkingDirectory = $PSScriptRoot
  $lnk.WindowStyle = 7
  $lnk.Save()
  Write-Host 'Listo: el taller se abre solo, minimizado, al iniciar Windows. Ejecutá este archivo otra vez para desactivarlo.'
}
