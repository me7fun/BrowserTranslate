' imt-lite tray launcher: runs imt-tray.ps1 with a hidden window (no console flash).
' Usage: wscript.exe imt-tray.vbs [imt-lite folder]  (default: the parent folder of this file)
' Keep this file ASCII-only: wscript reads it with the system code page.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
extra = ""
If WScript.Arguments.Count > 0 Then extra = " -ServerDir """ & WScript.Arguments(0) & """"
sh.Run "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & dir & "\imt-tray.ps1""" & extra, 0, False
