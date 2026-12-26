@echo off
setlocal
title Phecda 3D - Practica sin maquina
cd /d "%~dp0"
set "NODO=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODO%" set "NODO=node.exe"
"%NODO%" "%~dp0taller.mjs" --practica --abrir
pause
