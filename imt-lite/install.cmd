@echo off
rem imt-lite: double-click to install. Runs install.ps1 from this folder with PowerShell
rem (execution policy bypassed for this run only), passes every argument through unchanged,
rem returns the exit code of install.ps1. At the end: done with nothing to look at (0) closes
rem the window after a 5 second countdown (any key closes it at once); a problem, or messages
rem the user has to read, keeps the window open until a key is pressed. IMT_FROM_CMD=1 tells
rem install.ps1 it runs from here: it then returns 10 for "done, but read the messages";
rem 10 waits and is handed on as 0. Any other code waits and is handed on as it is.
rem timeout is called by its full path (a Unix timeout from Git may come first on PATH);
rem when input is redirected it fails at once, and 2>nul keeps that quiet. The exit code is
rem set by exit /b afterwards, so timeout cannot change it.
rem install.ps1 finds its files by its own location, so the current folder is left as it is
rem (relative paths given to -ImportFrom or -NodeZip still work from a terminal).
rem The folder and the arguments are saved before delayed expansion is turned on,
rem so characters such as the exclamation mark in them are kept as they are.
setlocal DisableDelayedExpansion
set "HERE=%~dp0"
set ARGS=%*
if not exist "%HERE%install.ps1" goto noscript
setlocal EnableDelayedExpansion
set "IMT_FROM_CMD=1"
(
  "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "!HERE!install.ps1" !ARGS!
  set "RC=!ERRORLEVEL!"
  if "!RC!"=="0" ("%SystemRoot%\System32\timeout.exe" /t 5 2>nul) else (pause)
  if "!RC!"=="10" set "RC=0"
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
