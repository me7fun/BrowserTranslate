' imt-lite tray launcher: runs imt-tray.ps1 with a hidden window (no console flash).
' Usage: wscript.exe imt-tray.vbs [imt-lite folder] [-Switch ["value"] ...]
'   - first argument (if it does not start with "-"): the imt-lite folder (default: the parent folder of this file)
'   - everything after it is passed to imt-tray.ps1 as is (values are quoted), e.g. -Node "<node.exe>" -Launcher "<launch.vbs>"
'     (the release build's launch.vbs uses these; a git clone runs this file with no arguments or just the folder)
' IMT_LAUNCH_DRYRUN=1: print the command instead of running it (tests; use cscript.exe).
' Keep this file ASCII-only: wscript reads it with the system code page.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
extra = ""
For i = 0 To WScript.Arguments.Count - 1
  a = WScript.Arguments(i)
  If Left(a, 1) = "-" Then
    extra = extra & " " & a
  ElseIf i = 0 Then
    extra = extra & " -ServerDir """ & a & """"
  Else
    extra = extra & " """ & a & """"
  End If
Next
cmd = "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\imt-tray.ps1""" & extra
If sh.Environment("PROCESS")("IMT_LAUNCH_DRYRUN") = "1" Then
  WScript.Echo cmd
  WScript.Quit 0
End If
sh.Run cmd, 0, False
