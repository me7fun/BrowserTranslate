' imt-lite fixed entry point for the release build (plans/imt-lite-dist-stage3.md 3b).
' install.ps1 copies this file to %LOCALAPPDATA%\imt-lite\app\launch.vbs (outside the version folders);
' the Start menu shortcut and the autostart entry point here, so they keep working after an update switches versions.
' What it does: read current.json in the same folder ({ "version": "...", "dir": "..." }) and run
'   wscript.exe versions\<dir>\tray\imt-tray.vbs "<versions\<dir>>" [-Node "<app\node\node.exe>"] -Launcher "<this file>" [other arguments]
' -Node is added only when app\node\node.exe exists (install.ps1 downloads it when the PC has no suitable Node).
' Other arguments (e.g. -ApplyStaged, -ResumeUpdate: reserved for the update transaction in 3d) are passed on as is.
' IMT_LAUNCH_DRYRUN=1: print the command (or the error) instead of running it or showing a message box (tests; use cscript.exe).
' Keep this file ASCII-only: wscript reads it with the system code page (the Chinese messages are built with ChrW).
Option Explicit
Dim sh, fso, dry, app, cur, text, re, ms, dirName, vdir, trayVbs, nodeExe, cmd, i, a

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dry = (sh.Environment("PROCESS")("IMT_LAUNCH_DRYRUN") = "1")
app = fso.GetParentFolderName(WScript.ScriptFullName)

' "9084 6C92" -> the characters U+9084 U+6C92
Function U(hexes)
  Dim parts, k, r
  parts = Split(hexes, " ")
  r = ""
  For k = 0 To UBound(parts)
    r = r & ChrW(CLng("&H" & parts(k)))
  Next
  U = r
End Function

Sub Fail(msg)
  If dry Then
    WScript.Echo "ERROR: " & msg
  Else
    MsgBox msg, 16, "imt-lite"
  End If
  WScript.Quit 1
End Sub

' "imt-lite is not fully installed (current.json not found); please run install.ps1 again."
Dim msgNotInstalled, msgBroken
msgNotInstalled = "imt-lite " & U("9084 6C92 6709 5B89 88DD 5B8C 6210 FF08 627E 4E0D 5230") & " current.json" & U("FF09 FF0C 8ACB 91CD 65B0 57F7 884C") & " install.ps1" & U("3002")
' "imt-lite installation data is incomplete (current.json is invalid, or that version's files are missing); please run install.ps1 again."
msgBroken = "imt-lite " & U("5B89 88DD 8CC7 6599 4E0D 5B8C 6574 FF08") & "current.json " & U("7684 5167 5BB9 4E0D 5C0D FF0C 6216 90A3 4E00 7248 7684 6A94 6848 4E0D 898B 4E86 FF09 FF0C 8ACB 91CD 65B0 57F7 884C") & " install.ps1" & U("3002")

cur = app & "\current.json"
If Not fso.FileExists(cur) Then Fail msgNotInstalled
If fso.GetFile(cur).Size = 0 Then Fail msgBroken
text = fso.OpenTextFile(cur, 1).ReadAll

Set re = New RegExp
re.Pattern = """dir""\s*:\s*""([^""]*)"""
Set ms = re.Execute(text)
If ms.Count = 0 Then Fail msgBroken
dirName = ms(0).SubMatches(0)

' a plain folder name under versions\ (no .., no slashes)
re.Pattern = "^[A-Za-z0-9][A-Za-z0-9._+-]*$"
If Not re.Test(dirName) Or InStr(dirName, "..") > 0 Then Fail msgBroken

vdir = app & "\versions\" & dirName
trayVbs = vdir & "\tray\imt-tray.vbs"
If Not fso.FileExists(trayVbs) Then Fail msgBroken

cmd = "wscript.exe """ & trayVbs & """ """ & vdir & """"
nodeExe = app & "\node\node.exe"
If fso.FileExists(nodeExe) Then cmd = cmd & " -Node """ & nodeExe & """"
cmd = cmd & " -Launcher """ & WScript.ScriptFullName & """"
For i = 0 To WScript.Arguments.Count - 1
  a = WScript.Arguments(i)
  If Left(a, 1) = "-" Then
    cmd = cmd & " " & a
  Else
    cmd = cmd & " """ & a & """"
  End If
Next

If dry Then
  WScript.Echo cmd
  WScript.Quit 0
End If
sh.Run cmd, 0, False
