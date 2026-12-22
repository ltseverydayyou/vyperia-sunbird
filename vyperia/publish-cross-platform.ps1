param(
    [Parameter(Mandatory=$true)][string]$Version,
    [Parameter(Mandatory=$true)][string]$Stage,
    [Parameter(Mandatory=$true)][string]$AndroidStage
)
$ErrorActionPreference='Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a semantic version' }
$Stage=(Resolve-Path -LiteralPath $Stage).Path
$AndroidStage=(Resolve-Path -LiteralPath $AndroidStage).Path
$Project='ltseverydayyou/vyperia-sunbird'
$Tag="vyperia-$Version"
$Pages='https://ltseverydayyou.github.io/vyperia-sunbird'
$Repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Tmp=Join-Path ([IO.Path]::GetTempPath()) ('vyperia-release-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($Tmp)
Push-Location $Repo
try {
    $Ref=(git rev-parse HEAD).Trim()
    $Remote=(git ls-remote origin refs/heads/main) -split '\s+'
    if ($LASTEXITCODE -or $Remote[0] -ne $Ref) { throw 'Push main before publishing' }
    $Android=Join-Path $AndroidStage 'Vyperia-Sunbird-Android-arm64.apk'
    $Report=Get-Content (Join-Path $AndroidStage 'build-info.json') -Raw | ConvertFrom-Json
    $Phone=Get-Content (Join-Path $Stage 'platforms/android-arm64/version.json') -Raw | ConvertFrom-Json
    $Win=Get-Content (Join-Path $Stage 'platforms/windows-x86_64/version.json') -Raw | ConvertFrom-Json
    $Hash=(Get-FileHash $Android -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($Hash -ne $Report.sha256 -or $Phone.sha256.'libphoenix-android-arm64.so' -ne $Report.loaderSha256 -or $Phone.release -ne $Version -or $Win.release -ne $Version -or $Phone.loader -ne $Win.loader -or !$Win.loader.EndsWith((git rev-parse --short HEAD).Trim())) { throw 'Platform artifacts do not match the release source' }
    $VersionUrl="$Pages/releases/$Version"
    $Check=Join-Path $Tmp 'download'
    $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 30 "$VersionUrl/version.json"
    if ($Code -ne '200') {
        node vyperia/publish-pages.mjs $Version $Stage
        if ($LASTEXITCODE) { throw 'Pages publication failed' }
    }
    $Ready=$false
    foreach ($Try in 1..60) {
        $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 15 "$Pages/version.json?v=$Version"
        if ($Code -eq '200' -and (Get-FileHash $Check).Hash -eq (Get-FileHash (Join-Path $Stage 'version.json')).Hash) { $Ready=$true; break }
        Start-Sleep -Seconds 5
    }
    if (!$Ready) { throw 'Pages deployment has not published the staged manifest' }
    node vyperia/verify-pages.mjs $Stage $VersionUrl
    if ($LASTEXITCODE) { throw 'Pages asset verification failed' }
    $Description= @(
        '## Install or update',
        '',
        '**Windows x64:** Exit Discord Phoenix first. Run this in PowerShell:',
        '',
        '~~~powershell',
        '$exe = Join-Path $env:TEMP ''Vyperia-Sunbird.exe''',
        ("Invoke-WebRequest '$VersionUrl/plugins/sunbird-windows-x86_64.exe' -OutFile " + '$exe'),
        'Start-Process $exe -ArgumentList ''--update-only'' -Wait',
        'Start-Process (Join-Path $env:LOCALAPPDATA ''Vyperia Sunbird\sunbird.exe'')',
        '~~~',
        '',
        "**Android ARM64:** [Download the APK](https://github.com/$Project/releases/download/$Tag/Vyperia-Sunbird-Android-arm64.apk). Install over your existing Vyperia Sunbird if the signing identity matches. Regular Discord remains a separate app.",
        '',
        "APK SHA-256: $Hash",
        '',
        "Windows launcher SHA-256: $($Win.sha256.'sunbird-windows-x86_64.exe')",
        '',
        'The plugin catalog and update manifests use platform-specific GitHub Pages URLs.',
        '',
        (Get-Content 'vyperia/CROSS-PLATFORM-CHANGELOG.md' -Raw)
    ) -join [Environment]::NewLine
    $Assets=@((Join-Path $Stage 'version.json'))
    $Assets+=@(Get-ChildItem (Join-Path $Stage 'plugins') -Recurse -File | ForEach-Object FullName)
    if ($Android) {
        $Assets+=$Android
        foreach ($Platform in 'android-arm64','windows-x86_64') {
            foreach ($Path in 'version.json','plugins/index.json') {
                $Copy=Join-Path $Tmp "$Platform-$([IO.Path]::GetFileName($Path))"
                Copy-Item (Join-Path $Stage "platforms/$Platform/$Path") $Copy
                $Assets+=$Copy
            }
        }
    }
    $Notes=Join-Path $Tmp 'release-notes.md'
    [IO.File]::WriteAllText($Notes,$Description,(New-Object Text.UTF8Encoding($false)))
    gh release create $Tag --repo $Project --target $Ref --title "Vyperia Sunbird $Version" --notes-file $Notes --draft @Assets
    if ($LASTEXITCODE) {throw 'Upload failed; check the GitHub draft'}
    $Uploaded=gh release view $Tag --repo $Project --json assets | ConvertFrom-Json
    foreach ($Asset in $Assets) {
        $RemoteAsset=@($Uploaded.assets | Where-Object name -eq ([IO.Path]::GetFileName($Asset)))
        $Expected='sha256:'+(Get-FileHash $Asset -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($RemoteAsset.Count -ne 1 -or $RemoteAsset[0].digest -ne $Expected) {throw "Digest mismatch for $Asset"}
    }
    gh release edit $Tag --repo $Project --draft=false
    if ($LASTEXITCODE) {throw 'GitHub release publication failed'}
} finally { Pop-Location; Remove-Item -LiteralPath $Tmp -Recurse -Force }
