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
$Pages='https://vyperia-sunbird-cb9185.gitlab.io'
$Repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Tmp=Join-Path ([IO.Path]::GetTempPath()) ('vyperia-release-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($Tmp)
Push-Location $Repo
try {
    $Ref=(git rev-parse HEAD).Trim()
    $Remote=(git ls-remote origin refs/heads/main) -split '\s+'
    if ($LASTEXITCODE -or $Remote[0] -ne $Ref) { throw 'Push main before publishing' }
    $ProjectId=(glab api "projects/$([uri]::EscapeDataString($Project))" | ConvertFrom-Json).id
    if ($LASTEXITCODE -or !$ProjectId) { throw 'Cannot find GitLab project' }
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
    $PackagePath="projects/$ProjectId/packages/generic/vyperia-sunbird/$Version/Vyperia-Sunbird-Android-arm64.apk"
    $PackageUrl="https://gitlab.com/api/v4/$PackagePath"
    $Packages=glab api "projects/$ProjectId/packages?package_name=vyperia-sunbird&package_version=$Version&package_type=generic" | ConvertFrom-Json
    if ($LASTEXITCODE) { throw 'Package lookup failed' }
    $Matching=@($Packages | Where-Object { $_.name -eq 'vyperia-sunbird' -and $_.version -eq $Version })
    $Already=$false
    foreach ($Package in $Matching) {
        $Files=glab api "projects/$ProjectId/packages/$($Package.id)/package_files" | ConvertFrom-Json
        if ($LASTEXITCODE) { throw 'Package file lookup failed' }
        foreach ($File in @($Files | Where-Object {$_.file_name -eq 'Vyperia-Sunbird-Android-arm64.apk'})) {
            if ($File.file_sha256 -ne $Hash -or $File.size -ne (Get-Item $Android).Length) { throw 'Package already exists with different APK bytes' }
            $Already=$true
        }
    }
    if (!$Already) {
        & glab api --method PUT --header 'Content-Type: application/octet-stream' --input $Android $PackagePath
        if ($LASTEXITCODE) { throw 'APK upload failed' }
    }
    $Packages=glab api "projects/$ProjectId/packages?package_name=vyperia-sunbird&package_version=$Version&package_type=generic" | ConvertFrom-Json
    if ($LASTEXITCODE) { throw 'Package lookup failed after upload' }
    $Verified=$false
    foreach ($Package in @($Packages | Where-Object { $_.name -eq 'vyperia-sunbird' -and $_.version -eq $Version })) {
        $Files=glab api "projects/$ProjectId/packages/$($Package.id)/package_files" | ConvertFrom-Json
        if ($LASTEXITCODE) { throw 'Package file lookup failed' }
        if (@($Files | Where-Object {$_.file_name -eq 'Vyperia-Sunbird-Android-arm64.apk' -and $_.file_sha256 -eq $Hash -and $_.size -eq (Get-Item $Android).Length}).Count -gt 0) { $Verified=$true }
    }
    if (!$Verified) { throw 'GitLab did not confirm the uploaded APK checksum' }
    $Links=@(
        @{name='Windows x64 launcher (.exe)';url="$VersionUrl/plugins/sunbird-windows-x86_64.exe";direct_asset_path='/plugins/sunbird-windows-x86_64.exe';link_type='package'},
        @{name='Windows x64 runtime (.dll)';url="$VersionUrl/plugins/phoenix-windows-x86_64.dll";direct_asset_path='/plugins/phoenix-windows-x86_64.dll';link_type='package'},
        @{name='Android ARM64 app (.apk)';url=$PackageUrl;direct_asset_path='/Vyperia-Sunbird-Android-arm64.apk';link_type='package'},
        @{name='Windows plugin catalog';url="$VersionUrl/platforms/windows-x86_64/plugins/index.json";direct_asset_path='/platforms/windows-x86_64/plugins/index.json';link_type='other'},
        @{name='Android plugin catalog';url="$VersionUrl/platforms/android-arm64/plugins/index.json";direct_asset_path='/platforms/android-arm64/plugins/index.json';link_type='other'},
        @{name='Windows manifest and SHA-256';url="$VersionUrl/platforms/windows-x86_64/version.json";direct_asset_path='/platforms/windows-x86_64/version.json';link_type='other'},
        @{name='Android manifest and SHA-256';url="$VersionUrl/platforms/android-arm64/version.json";direct_asset_path='/platforms/android-arm64/version.json';link_type='other'}
    )
    foreach ($File in Get-ChildItem -LiteralPath (Join-Path $Stage 'plugins') -Recurse -File) {
        $Relative=$File.FullName.Substring($Stage.Length+1).Replace('\','/')
        if ($File.Name -in @('sunbird-windows-x86_64.exe','phoenix-windows-x86_64.dll')) {continue}
        $Links+=@{name=$File.Name;url="$VersionUrl/$Relative";direct_asset_path="/$Relative";link_type='package'}
    }
    $Links+=@{name='Legacy Windows manifest';url="$VersionUrl/version.json";direct_asset_path='/version.json';link_type='other'}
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
        "**Android ARM64:** [Download the APK](https://gitlab.com/$Project/-/releases/$Tag/downloads/Vyperia-Sunbird-Android-arm64.apk). Install over your existing Vyperia Sunbird if the signing identity matches. Regular Discord remains a separate app.",
        '',
        "APK SHA-256: $Hash",
        '',
        "Windows launcher SHA-256: $($Win.sha256.'sunbird-windows-x86_64.exe')",
        '',
        'The plugin catalog and update manifests use platform-specific GitLab Pages URLs.',
        '',
        (Get-Content 'vyperia/CROSS-PLATFORM-CHANGELOG.md' -Raw)
    ) -join [Environment]::NewLine
    $Body=@{name="Vyperia Sunbird $Version";tag_name=$Tag;ref=$Ref;description=$Description;assets=@{links=$Links}}
    $Json=Join-Path $Tmp 'release-request.json'
    [IO.File]::WriteAllText($Json,($Body|ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
    & glab api --method POST --input $Json "projects/$ProjectId/releases" --silent
    if ($LASTEXITCODE) { throw 'Release creation failed (verified assets remain available)' }
    Write-Output "Published https://gitlab.com/$Project/-/releases/$Tag; verified both platforms and Android package checksum."
} finally {
    Pop-Location
    Remove-Item -LiteralPath $Tmp -Recurse -Force
}
