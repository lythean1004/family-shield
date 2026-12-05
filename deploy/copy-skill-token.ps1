# Copy the Kakao skill header token (x-skill-token) from the VM to the Windows clipboard.
# Usage: powershell -ExecutionPolicy Bypass -File deploy\copy-skill-token.ps1
# Then paste it into Open Builder: 헤더값 입력 and 테스트 헤더값 입력.
# Security scan 2026-12-04 (#117): the clipboard is cleared after 60 seconds if it still holds the token,
# and the value is kept out of clipboard history (Windows clipboard history/cloud sync).
$ErrorActionPreference = 'Continue'
$line = ssh -o BatchMode=yes fs-ncp "sudo grep '^SKILL_HEADER_TOKEN=' /etc/family-shield/skill.env" 2>$null
if (-not $line) { Write-Host 'Could not read the token from the VM. Check: ssh fs-ncp'; exit 1 }
$token = ($line -split '=', 2)[1].Trim()
$line = $null
Add-Type -AssemblyName System.Windows.Forms
$data = New-Object System.Windows.Forms.DataObject
$data.SetText($token)
# Excluded from clipboard history and cloud clipboard
$flag = New-Object System.IO.MemoryStream (,[byte[]](0,0,0,0))
$data.SetData('ExcludeClipboardContentFromMonitorProcessing', $flag)
$data.SetData('CanIncludeInClipboardHistory', (New-Object System.IO.MemoryStream (,[byte[]](0,0,0,0))))
$data.SetData('CanUploadToCloudClipboard', (New-Object System.IO.MemoryStream (,[byte[]](0,0,0,0))))
[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)
Write-Host "Copied ($($token.Length) characters). Paste it with Ctrl+V within 60 seconds."
for ($i = 60; $i -gt 0; $i -= 5) { Start-Sleep -Seconds 5 }
if ((Get-Clipboard -Raw) -eq $token) { Set-Clipboard -Value $null; Write-Host 'Clipboard cleared.' }
else { Write-Host 'Clipboard already changed; left as is.' }
$token = $null
