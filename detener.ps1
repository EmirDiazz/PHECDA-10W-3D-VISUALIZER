# Cierra solo los servidores iniciados desde esta carpeta, incluidas las versiones anteriores.
$ErrorActionPreference = 'Stop'
$scripts = 'taller.mjs', 'puesto.mjs', 'servidor.mjs' | ForEach-Object { Join-Path $PSScriptRoot $_ }
$abiertos = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
  $linea = $_.CommandLine
  $linea -and ($scripts | Where-Object { $linea.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
})
foreach ($puerto in 8787, 8797) {
  try { $estado = Invoke-RestMethod "http://127.0.0.1:$puerto/estado.json" -TimeoutSec 2 } catch { continue }
  if ($estado.app -eq 'phecda-taller' -and -not $estado.practica -and ($estado.running -or $estado.moving -or $estado.laser)) {
    Write-Host 'La Phecda está trabajando. No se cerró nada.'
    exit 1
  }
}
if (-not $abiertos) { Write-Host 'El taller no estaba abierto.'; exit }
$abiertos | ForEach-Object { Stop-Process -Id $_.ProcessId }
Write-Host 'Taller cerrado.'
