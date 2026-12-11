' Yakuru uninstall window launcher (plans/yakuru-rename.md, "uninstall without a console window").
' register.ps1 copies this file to %LOCALAPPDATA%\Yakuru\app\uninstall.vbs, next to the fixed uninstall entry
' app\uninstall.ps1 (uninstall-entry.ps1) and app\uninstall.cmd. The Start menu shortcut "Remove Yakuru" and the
' UninstallString of "Settings > Apps" run: wscript.exe "<app>\uninstall.vbs"
' What it does: run uninstall.ps1 from the same folder with a hidden console and -Gui (the entry then shows a window):
'   powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "<this folder>\uninstall.ps1" -Gui [other arguments]
' Other arguments are passed on as is (values are quoted), e.g. -StartMenuDir "<folder>" -UninstallKey "<key>" (tests).
' The current folder is set to %TEMP% first: the uninstall deletes this folder, and a process whose current folder
' is inside it would keep it from being deleted.
' IMT_LAUNCH_DRYRUN=1: print the command instead of running it (tests; use cscript.exe).
' Keep this file ASCII-only: wscript reads it with the system code page.
Option Explicit
Dim sh, dir, extra, i, a, cmd, tmp

Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
extra = ""
For i = 0 To WScript.Arguments.Count - 1
  a = WScript.Arguments(i)
  If Left(a, 1) = "-" Then
    extra = extra & " " & a
  Else
    extra = extra & " """ & a & """"
  End If
Next
cmd = """" & sh.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe"" -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\uninstall.ps1"" -Gui" & extra
If sh.Environment("PROCESS")("IMT_LAUNCH_DRYRUN") = "1" Then
  WScript.Echo cmd
  WScript.Quit 0
End If
tmp = sh.ExpandEnvironmentStrings("%TEMP%")
On Error Resume Next
sh.CurrentDirectory = tmp
On Error GoTo 0
sh.Run cmd, 0, False
