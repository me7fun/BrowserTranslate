@echo off
rem imt-lite: double-click to install. Runs install.ps1 from this folder with PowerShell
rem (execution policy bypassed for this run only), passes every argument through unchanged,
rem keeps the window open at the end and returns the exit code of install.ps1.
rem install.ps1 finds its files by its own location, so the current folder is left as it is
rem (relative paths given to -ImportFrom or -NodeZip still work from a terminal).
rem The folder and the arguments are saved before delayed expansion is turned on,
rem so characters such as the exclamation mark in them are kept as they are.
setlocal DisableDelayedExpansion
set "HERE=%~dp0"
set ARGS=%*
if not exist "%HERE%install.ps1" goto noscript
setlocal EnableDelayedExpansion
(
  "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "!HERE!install.ps1" !ARGS!
  set "RC=!ERRORLEVEL!"
  pause
  exit /b !RC!
)

:noscript
setlocal
rem Only this branch prints Chinese. This file is UTF-8 without BOM: switch the console to
rem code page 65001, print, and switch back to the code page it had before. The Chinese
rem text, the switch back, pause and exit are all on one line: cmd works out where the
rem next line starts wrongly after a line with UTF-8 characters, so it must not read on.
set "OLDCP="
for /f "tokens=*" %%a in ('chcp') do for %%b in (%%a) do set "OLDCP=%%b"
if defined OLDCP set "OLDCP=%OLDCP:.=%"
chcp 65001 >nul
echo 這個資料夾裡找不到 install.ps1，沒辦法安裝。& echo 請先把 zip 全部解壓縮，再到解出來的資料夾按兩下 install.cmd。& (if defined OLDCP chcp %OLDCP% >nul)& pause& exit /b 1
