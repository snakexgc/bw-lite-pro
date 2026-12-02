$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $version = (Get-Content -LiteralPath manifest.json -Raw | ConvertFrom-Json).version
    if ($version -notmatch '^[0-9]+(\.[0-9]+){0,3}$') { throw 'Invalid manifest version' }
    $dist = [IO.Directory]::CreateDirectory((Join-Path $PSScriptRoot 'dist'))
    if ($dist.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'dist must be a regular directory' }

    $name = "bw-lite-pro-$version-chrome-unpacked"
    $folder = Join-Path $dist.FullName $name
    $zip = "$folder.zip"
    $staging = Join-Path $dist.FullName ('.pack-chrome-' + [Guid]::NewGuid().ToString('N'))
    $stagedFolder = Join-Path $staging $name
    $stagedZip = "$stagedFolder.zip"

    function Assert-DirectChild($path, $parent) {
        if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($path)) -ne [IO.Path]::GetFullPath($parent)) {
            throw "Unexpected package path: $path"
        }
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Unexpected link: $path" }
    }

    $files = @(Get-Content -LiteralPath package-files.txt)
    foreach ($file in $files) {
        if ($file -notmatch '^[A-Za-z0-9_][A-Za-z0-9._-]*(/[A-Za-z0-9_][A-Za-z0-9._-]*)*$' -or
            !(Test-Path -LiteralPath $file)) { throw "Invalid package entry: $file" }
    }
    $lock = [IO.FileStream]::new((Join-Path $dist.FullName '.pack-chrome.lock'), [IO.FileMode]::OpenOrCreate,
        [IO.FileAccess]::ReadWrite, [IO.FileShare]::None, 4096, [IO.FileOptions]::DeleteOnClose)
    try {
        Assert-DirectChild $staging $dist.FullName
        Assert-DirectChild $stagedFolder $staging
        Assert-DirectChild $stagedZip $staging
        [void][IO.Directory]::CreateDirectory($stagedFolder)
        tar.exe -a -c -f $stagedZip -- @files
        if ($LASTEXITCODE -ne 0) { throw 'Could not build the ZIP' }
        tar.exe -x -f $stagedZip -C $stagedFolder
        if ($LASTEXITCODE -ne 0) { throw 'Could not unpack the ZIP' }
        foreach ($file in $files) {
            if (!(Test-Path -LiteralPath (Join-Path $stagedFolder $file))) { throw "Missing packaged entry: $file" }
        }

        Assert-DirectChild $folder $dist.FullName
        Assert-DirectChild $zip $dist.FullName
        if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
        if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
        Move-Item -LiteralPath $stagedFolder -Destination $folder
        Move-Item -LiteralPath $stagedZip -Destination $zip
        Write-Output "ZIP: $zip"
        Write-Output "Load unpacked: $folder"
    } finally {
        $lock.Dispose()
        Assert-DirectChild $staging $dist.FullName
        if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
    }
} finally { Pop-Location }
