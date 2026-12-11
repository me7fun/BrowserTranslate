@echo off
rem imt-lite: double-click to uninstall. Runs uninstall.ps1 from this folder with PowerShell
rem (execution policy bypassed for this run only), passes every argument through unchanged,
rem keeps the window open at the end and returns the exit code of uninstall.ps1.
rem Works both in the folder unpacked from the zip and in the installed copy
rem under LOCALAPPDATA\imt-lite\app\versions\(version), which uninstall.ps1 deletes
rem together with this file. So:
rem (1) Leave this folder first, or it cannot be deleted. The cd comes before setlocal,
rem     because leaving the script goes back to the folder that was current at setlocal.
rem     The folder of this file is saved on the same line, so it is read before the cd.
rem (2) cmd must not read this file again once PowerShell has deleted it: falling off the
rem     end, exit /b and goto all read it and print errors. The last line therefore starts
rem     with (goto), which ends this script while the file still exists; the rest of that
rem     line (PowerShell, pause) still runs, without the script.
rem (3) Exit code: pause keeps the exit code of PowerShell. When cmd was started just for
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
(goto) 2>nul & "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%HERE%uninstall.ps1" %* & pause & if "%OWNCMD%"=="1" exit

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
