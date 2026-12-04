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
$Pages='https://vyperia-sunbird-cb9185.gitlab.io'
$Repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $Repo
try {
    $Ref=(git rev-parse HEAD).Trim()
    $Remote=(git ls-remote origin refs/heads/main) -split '\s+'
    if ($LASTEXITCODE -or $Remote[0] -ne $Ref) { throw 'Push main before publishing' }
    $ProjectId=(glab api "projects/$([uri]::EscapeDataString($Project))" | ConvertFrom-Json).id
    if ($LASTEXITCODE -or !$ProjectId) { throw 'Cannot find GitLab project' }
    $Manifest=Get-Content (Join-Path $Stage 'version.json') -Raw | ConvertFrom-Json
    if (!$Manifest.loader -or !$Manifest.loader_crcs.'phoenix-windows-x86_64.dll' -or !$Manifest.launcher_crcs.'sunbird-windows-x86_64.exe') { throw 'Invalid release manifest' }
    $Count=@(Get-Content (Join-Path $Stage 'plugins/index.json') -Raw | ConvertFrom-Json).Count
    if (!$Description) { $Description="Windows x64 launcher and runtime with $Count catalog entries. Downloads are hosted on GitLab Pages." }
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
            $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 15 "$Pages/version.json"
            if ($Code -eq '200' -and (Get-FileHash $Check).Hash -eq (Get-FileHash (Join-Path $Stage 'version.json')).Hash) { $Ready=$true; break }
            Start-Sleep -Seconds 5
        }
        if (!$Ready) { throw 'Pages deployment has not published the staged manifest. Re-run after the pipeline succeeds.' }
        $Links=@()
        foreach ($File in Get-ChildItem -LiteralPath $Stage -Recurse -File) {
            $Relative=$File.FullName.Substring($Stage.Length+1).Replace('\','/')
            $Url="$VersionUrl/$Relative"
            & curl.exe --fail --silent --show-error --location --output $Check --max-time 120 $Url
            if ($LASTEXITCODE -or (Get-FileHash $Check).Hash -ne (Get-FileHash $File.FullName).Hash) { throw "Pages asset mismatch: $Relative" }
            $Links+=@{name=$File.Name;url=$Url;direct_asset_path="/$Relative";link_type='package'}
        }
        $Body=@{name="Vyperia Sunbird $Version";tag_name=$Tag;ref=$Ref;description=$Description;assets=@{links=$Links}}
        $Json=Join-Path $Tmp 'release-request.json'
        [IO.File]::WriteAllText($Json,($Body|ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
        & glab api --method POST --input $Json "projects/$ProjectId/releases" --silent
        if ($LASTEXITCODE) { throw 'Release creation failed (Pages assets remain available)' }
        Write-Output "Published https://gitlab.com/$Project/-/releases/$Tag; verified $($Links.Count) Pages assets."
    } finally { Remove-Item -LiteralPath $Tmp -Recurse -Force }
} finally { Pop-Location }
