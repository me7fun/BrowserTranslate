@echo off
rem imt-lite: double-click to uninstall. Runs uninstall.ps1 from this folder with PowerShell
rem (execution policy bypassed for this run only), passes every argument through unchanged,
rem returns the exit code of uninstall.ps1. At the end: done with nothing to look at (0) closes
rem the window after a 5 second countdown (any key closes it at once); a problem, or messages
rem the user has to read, keeps the window open until a key is pressed. IMT_FROM_CMD=1 tells
rem uninstall.ps1 (also through the fixed entry app\uninstall.ps1) it runs from here: it then
rem returns 10 for "done, but read the messages"; 10 waits and is handed on as 0.
rem timeout is called by its full path (a Unix timeout from Git may come first on PATH);
rem when input is redirected it fails at once, and 2>nul keeps that quiet.
rem Works both in the folder unpacked from the zip and in the installed copy
rem under LOCALAPPDATA\imt-lite\app\versions\(version), which uninstall.ps1 deletes
rem together with this file. So:
rem (1) Leave this folder first, or it cannot be deleted. The cd comes before setlocal,
rem     because leaving the script goes back to the folder that was current at setlocal.
rem     The folder of this file is saved on the same line, so it is read before the cd.
rem (2) cmd must not read this file again once PowerShell has deleted it: falling off the
rem     end, exit /b and goto all read it and print errors. The last line therefore starts
rem     with (goto), which ends this script while the file still exists; the rest of that
rem     line still runs, without the script. IMT_FROM_CMD is set on that line too: a variable
rem     set before would be dropped by the setlocal that (goto) ends. It is not cleared again:
rem     in a .cmd file a successful set resets ERRORLEVEL to 0, which would lose the exit code.
rem     When cmd was started just for this file it ends anyway; typed at a cmd prompt, the
rem     variable stays in that prompt.
rem (3) Exit code: no variables can be read on that line (they were expanded before
rem     PowerShell ran), so it uses "if errorlevel", which is checked when it runs:
rem     11 or more -> pause (keeps the exit code); exactly 10 -> pause, then cmd /c exit 0
rem     hands on 0; 1 to 9 -> pause; exactly 0 -> countdown, then cmd /c exit 0 puts the exit
rem     code back to 0 (timeout sets 1 when input is redirected); below 0 -> pause.
rem     When cmd was started just for
rem     this file (double-click, or started from PowerShell or another program, so the
rem     command line has /c), a plain exit hands it on as the exit code of cmd. When it was
rem     typed at a cmd prompt, there is no exit (it would close that window); ERRORLEVEL
rem     there is already the exit code of PowerShell.
rem No delayed expansion on the last line, so characters such as the exclamation mark in
rem the arguments or in the folder name are passed on as they are.
if not exist "%~dp0uninstall.ps1" goto noscript
(cd /d "%TEMP%" 2>nul || cd /d "%SystemRoot%") & setlocal DisableDelayedExpansion & set "HERE=%~dp0"
set "OWNCMD=0"
setlocal EnableDelayedExpansion
set "CL=!cmdcmdline!"
set "NOC=!CL:/c =!"
if not "!NOC!"=="!CL!" set "OWNCMD=1"
endlocal & set "OWNCMD=%OWNCMD%"
(goto) 2>nul & set "IMT_FROM_CMD=1" & "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%HERE%uninstall.ps1" %* & (if errorlevel 11 (pause) else if errorlevel 10 (pause & "%SystemRoot%\System32\cmd.exe" /d /c exit 0) else if errorlevel 1 (pause) else if errorlevel 0 ("%SystemRoot%\System32\timeout.exe" /t 5 2>nul & "%SystemRoot%\System32\cmd.exe" /d /c exit 0) else (pause)) & if "%OWNCMD%"=="1" exit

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
echo 這個資料夾裡找不到 uninstall.ps1，沒辦法移除。& echo 請先把 zip 全部解壓縮，再到解出來的資料夾按兩下 uninstall.cmd。& (if defined OLDCP chcp %OLDCP% >nul)& pause& exit /b 1
