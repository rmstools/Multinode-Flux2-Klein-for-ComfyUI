$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
$shell = New-Object -ComObject WScript.Shell
$desktopDirectory = $shell.SpecialFolders.Item('Desktop')
if (-not [IO.Directory]::Exists($desktopDirectory)) { throw 'Desktop folder not found.' }
function File-Hash($path) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($path))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Read-Owned($specification) {
    @(Get-ChildItem -LiteralPath $desktopDirectory -Filter '*.lnk' -File | ForEach-Object {
        if ($_.FullName -eq $temporaryPath) { return }
        try { $link = $shell.CreateShortcut($_.FullName) } catch { return }
        if ($link.Description -eq $specification.owner -or ($specification.previousOwner -and $link.Description -eq $specification.previousOwner)) {
            $icon = $link.IconLocation -replace ',\s*-?\d+$',''
            @{ path=$_.FullName; target=$link.TargetPath; arguments=$link.Arguments;
               workingDirectory=$link.WorkingDirectory; icon=$icon; owner=$link.Description;
               targetExists=[IO.File]::Exists($link.TargetPath) -or [IO.Directory]::Exists($link.TargetPath);
               iconExists=[IO.File]::Exists($icon); hash=(File-Hash $_.FullName) }
        }
    })
}
function Assert-Unchanged($links, $expected) {
    if ($links.Count -ne @($expected).Count) { throw 'Shortcuts changed. Refresh and try again.' }
    foreach ($item in $links) {
        $match = @($expected | Where-Object { $_.path -eq $item.path -and $_.hash -eq $item.hash })
        if ($match.Count -ne 1) { throw 'Shortcuts changed. Refresh and try again.' }
    }
}
if ($request.operation -eq 'inspect') {
    $states = @{}
    foreach ($specification in $request.specifications) { $states[$specification.kind] = @(Read-Owned $specification) }
    ConvertTo-Json -InputObject $states -Depth 6 -Compress
    exit 0
}
$owned = @(Read-Owned $request)
if ($null -ne $request.expected) { Assert-Unchanged $owned @($request.expected) }
if ($request.operation -eq 'remove') {
    foreach ($item in $owned) {
        # Recheck the ownership and bytes immediately before removing an RMS link.
        $link = $shell.CreateShortcut($item.path)
        if ($link.Description -ne $request.owner -and $link.Description -ne $request.previousOwner) { throw 'Shortcut owner changed.' }
        if ((File-Hash $item.path) -ne $item.hash) { throw 'Shortcut changed.' }
        $backupDirectory = Join-Path $env:LOCALAPPDATA 'RMS_Helper\shortcut-backups'
        [IO.Directory]::CreateDirectory($backupDirectory) | Out-Null
        $backup = Join-Path $backupDirectory ($item.hash + '.lnk')
        if (-not [IO.File]::Exists($backup)) { [IO.File]::Copy($item.path, $backup) }
        Remove-Item -LiteralPath $item.path
    }
    @{ ok=$true; status='removed'; count=$owned.Count } | ConvertTo-Json -Compress
    exit 0
}

$index = 0
# Reuse shortcuts from this installation, including the previous package name.
$ownedPath = if ($owned.Count) { $owned[0].path } else { $null }
while ($true) {
    if ($ownedPath) { $shortcutPath = $ownedPath; $exists = $true; break }
    $suffix = if ($index -eq 0) { '' } elseif ($index -eq 1) { ' (Helper)' } else { " (Helper $index)" }
    $shortcutPath = Join-Path $desktopDirectory ($request.name + $suffix + '.lnk')
    $exists = Test-Path -LiteralPath $shortcutPath
    if (-not $exists) { break }
    if ([IO.File]::Exists($shortcutPath)) {
        $existingShortcut = $shell.CreateShortcut($shortcutPath)
        if ($existingShortcut.Description -eq $request.owner) { break }
    }
    $index++
    if ($index -gt 1000) { throw 'No available shortcut name.' }
}

# Explorer caches icons by path, so changed artwork needs a new filename.
$iconBytes = [IO.File]::ReadAllBytes($request.icon)
$sha256 = [Security.Cryptography.SHA256]::Create()
try { $iconHash = [BitConverter]::ToString($sha256.ComputeHash($iconBytes)).Replace('-', '').ToLowerInvariant() }
finally { $sha256.Dispose() }
$iconDirectory = Join-Path $env:LOCALAPPDATA 'RMS_Helper\shortcut-icons'
[IO.Directory]::CreateDirectory($iconDirectory) | Out-Null
$iconPath = Join-Path $iconDirectory ($iconHash + '.ico')
if (-not [IO.File]::Exists($iconPath)) { [IO.File]::WriteAllBytes($iconPath, $iconBytes) }

$paths = if ($owned.Count) { @($owned | ForEach-Object { $_.path }) } else { @($shortcutPath) }
$updatedPaths = @()
foreach ($shortcutPath in $paths) {
$temporaryPath = Join-Path $desktopDirectory ('.rms-' + [guid]::NewGuid().ToString('N') + '.lnk')
$shortcut = $shell.CreateShortcut($temporaryPath)
$shortcut.TargetPath = $request.target
$shortcut.WorkingDirectory = $request.workingDirectory
$shortcut.Arguments = $request.arguments
$shortcut.Description = $request.owner
$shortcut.IconLocation = $iconPath + ',0'
$shortcut.WindowStyle = 1
try {
    $shortcut.Save()
    if ($exists) {
        $current = @(Read-Owned $request)
        Assert-Unchanged $current $owned
        $backupDirectory = Join-Path $env:LOCALAPPDATA 'RMS_Helper\shortcut-backups'
        [IO.Directory]::CreateDirectory($backupDirectory) | Out-Null
        $hash = File-Hash $shortcutPath
        $backup = Join-Path $backupDirectory ($hash + '.lnk')
        if (-not [IO.File]::Exists($backup)) { [IO.File]::Copy($shortcutPath, $backup) }
        [IO.File]::Replace($temporaryPath, $shortcutPath, [System.Management.Automation.Language.NullString]::Value)
        # Keep checking the untouched links against their original bytes on the next iteration.
        foreach ($item in $owned) { if ($item.path -eq $shortcutPath) { $item.hash = File-Hash $shortcutPath } }
    } else {
        # File.Move refuses a destination created by somebody else in the meantime.
        [IO.File]::Move($temporaryPath, $shortcutPath)
    }
} finally {
    if ([IO.File]::Exists($temporaryPath)) { Remove-Item -LiteralPath $temporaryPath }
}
if (-not [IO.File]::Exists($shortcutPath)) { throw 'Shortcut was not saved.' }
$updatedPaths += $shortcutPath
}
@{ ok = $true; status = $(if ($exists) { 'updated' } else { 'created' }); path = $updatedPaths[0]; paths = $updatedPaths } | ConvertTo-Json -Compress
