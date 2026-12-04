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
$Repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $Repo
try {
    $Ref=(git rev-parse HEAD).Trim()
    if ($LASTEXITCODE) { throw 'Cannot identify commit' }
    $Remote=(git ls-remote origin refs/heads/main) -split '\s+'
    if ($LASTEXITCODE -or $Remote[0] -ne $Ref) { throw 'Push main before publishing' }
    $ProjectId=(glab api "projects/$([uri]::EscapeDataString($Project))" | ConvertFrom-Json).id
    if ($LASTEXITCODE -or !$ProjectId) { throw 'Cannot find GitLab project' }
    $Manifest=Get-Content (Join-Path $Stage 'version.json') -Raw | ConvertFrom-Json
    if (!$Manifest.loader -or !$Manifest.loader_crcs.'phoenix-windows-x86_64.dll' -or !$Manifest.launcher_crcs.'sunbird-windows-x86_64.exe') { throw 'Invalid release manifest' }
    $Count=@($Manifest.plugins.PSObject.Properties).Count
    $Count+=@($Manifest.wasm_plugins.PSObject.Properties | Where-Object Name -Like "vyperia-*").Count
    if (!$Description) { $Description="Windows x64 launcher and runtime with $Count Vencord ports and native PinDMs. See vyperia/COMPATIBILITY.md for coverage." }
    $Files=@(Get-ChildItem -LiteralPath $Stage -Recurse -File)
    if ($Files.Count -lt 5) { throw 'Incomplete release' }
    $Base="projects/$ProjectId/packages/generic/vyperia-windows/$Version"
    $Links=@()
    $Tmp=Join-Path ([IO.Path]::GetTempPath()) ('vyperia-release-'+[guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($Tmp)
    try {
        foreach ($File in $Files) {
            $Relative=$File.FullName.Substring($Stage.Length+1).Replace('\','/')
            $Api="$Base/$($File.Name)"
            $Url="https://gitlab.com/api/v4/$Api"
            $Check=Join-Path $Tmp $File.Name
            $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 120 $Url
            if ($LASTEXITCODE) { throw "Cannot query $Relative" }
            if ($Code -eq '404') {
                & glab api --method PUT --header 'Content-Type: application/octet-stream' --input $File.FullName $Api --silent
                if ($LASTEXITCODE) { throw "Upload failed: $Relative" }
                $Code=$null
                foreach ($Try in 1..5) {
                    if ($Try -gt 1) { Start-Sleep -Seconds $Try }
                    $Probe="$($Url)?verify=$([guid]::NewGuid().ToString('N'))"
                    $Code=& curl.exe --silent --location --output $Check --write-out '%{http_code}' --max-time 120 $Probe
                    if ($LASTEXITCODE) { throw "Cannot query $Relative after uploading" }
                    if ($Code -eq '200') { break }
                    if ($Code -notin @('404','429','502','503','504')) { break }
                }
                if ($Code -ne '200') { throw "Public download returned HTTP $Code for $Relative" }
            } elseif ($Code -ne '200') { throw "Unexpected HTTP $Code for $Relative" }
            if ((Get-FileHash -LiteralPath $Check).Hash -ne (Get-FileHash -LiteralPath $File.FullName).Hash) { throw "Remote file differs: $Relative" }
            Write-Output "Verified $Relative"
            $Links+=@{name=$File.Name;url=$Url;direct_asset_path="/$Relative";link_type='package'}
        }
        $Body=@{
            name="Vyperia Sunbird $Version"
            tag_name=$Tag
            ref=$Ref
            description=$Description
            assets=@{links=$Links}
        }
        $Json=Join-Path $Tmp 'release-request.json'
        [IO.File]::WriteAllText($Json,($Body|ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
        & glab api --method POST --input $Json "projects/$ProjectId/releases" --silent
        if ($LASTEXITCODE) { throw 'Release creation failed (package assets are still available)' }
        Write-Output "Published https://gitlab.com/$Project/-/releases/$Tag"
        $Latest="https://gitlab.com/$Project/-/releases/permalink/latest/downloads/version.json"
        & curl.exe --fail --silent --show-error --location --output (Join-Path $Tmp 'latest.json') --max-time 30 $Latest
        if ($LASTEXITCODE) { throw 'Latest release manifest could not be downloaded' }
        if ((Get-FileHash (Join-Path $Tmp 'latest.json')).Hash -ne (Get-FileHash (Join-Path $Stage 'version.json')).Hash) { throw 'Latest release manifest mismatch' }
        Write-Output 'Latest release manifest verified.'
    } finally { Remove-Item -LiteralPath $Tmp -Recurse -Force }
} finally { Pop-Location }
