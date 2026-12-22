param(
    [Parameter(Mandatory=$true)][string]$Version,
    [Parameter(Mandatory=$true)][string]$Stage,
    [string]$Description
)
$ErrorActionPreference='Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a semantic version' }
$Stage=(Resolve-Path -LiteralPath $Stage).Path
$Project='ltseverydayyou/vyperia-sunbird'
$Tag="vyperia-$Version"
$Pages='https://ltseverydayyou.github.io/vyperia-sunbird'
$Repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $Repo
try {
    $Ref=(git rev-parse HEAD).Trim()
    $Remote=(git ls-remote origin refs/heads/main) -split '\s+'
    if ($LASTEXITCODE -or $Remote[0] -ne $Ref) { throw 'Push main before publishing' }
    $Manifest=Get-Content (Join-Path $Stage 'version.json') -Raw | ConvertFrom-Json
    if (!$Manifest.loader -or !$Manifest.loader_crcs.'phoenix-windows-x86_64.dll' -or !$Manifest.launcher_crcs.'sunbird-windows-x86_64.exe') { throw 'Invalid release manifest' }
    $Count=(Get-Content (Join-Path $Stage 'plugins/index.json') -Raw | ConvertFrom-Json).Count
    if (!$Description) { $Description="Windows x64 launcher and runtime with $Count catalog entries. Downloads are hosted on GitHub Pages." }
    $VersionUrl="$Pages/releases/$Version"
    $Tmp=Join-Path ([IO.Path]::GetTempPath()) ('vyperia-release-'+[guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($Tmp)
    try {
        $Check=Join-Path $Tmp 'download'
        $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 30 "$VersionUrl/version.json"
        if ($Code -ne '200') {
            node vyperia/publish-pages.mjs $Version $Stage
            if ($LASTEXITCODE) { throw 'Pages publication failed' }
        }
        $Ready=$false
        foreach ($Try in 1..36) {
            $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 15 "$Pages/version.json?v=$Version"
            if ($Code -eq '200' -and (Get-FileHash $Check).Hash -eq (Get-FileHash (Join-Path $Stage 'version.json')).Hash) { $Ready=$true; break }
            Start-Sleep -Seconds 5
        }
        if (!$Ready) { throw 'Pages deployment has not published the staged manifest. Re-run after the pipeline succeeds.' }
        node vyperia/verify-pages.mjs $Stage $VersionUrl
        if ($LASTEXITCODE) { throw 'Pages asset verification failed' }
        $Assets=@((Join-Path $Stage 'version.json'))
        $Assets+=@(Get-ChildItem (Join-Path $Stage 'plugins') -Recurse -File | ForEach-Object FullName)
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
    } finally { Remove-Item -LiteralPath $Tmp -Recurse -Force }
} finally { Pop-Location }
