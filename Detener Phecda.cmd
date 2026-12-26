@echo off
setlocal
title Phecda 3D - Detener
echo Esto cierra el taller en esta PC y en los demas dispositivos.
echo Si hay un trabajo en marcha, NO sigas: usa "Parar" en la pantalla o el interruptor de la maquina.
echo.
choice /c SN /m "La Phecda esta quieta y con el laser apagado"
if errorlevel 2 exit /b
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0detener.ps1"
pause
