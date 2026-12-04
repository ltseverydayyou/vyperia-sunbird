[CmdletBinding(SupportsShouldProcess)]
param(
    [string] $Source = (Join-Path $PSScriptRoot 'dist')
)

$ErrorActionPreference = 'Stop'
$SunbirdPath = Join-Path $env:LOCALAPPDATA 'DiscordPhoenix\sunbird'
$PluginPath = Join-Path $SunbirdPath 'plugins'
if (-not (Test-Path -LiteralPath $SunbirdPath -PathType Container)) {
    throw 'Open Discord Phoenix with Sunbird once before installing the ports.'
}

$Ports = @(Get-ChildItem -LiteralPath $Source -File | Where-Object Name -Match '^vyperia-[a-z0-9]+(?:-[a-z0-9]+)*\.(js|wasm)$')
if ($Ports.Count -eq 0) {
    throw 'No built Vyperia plugins were found.'
}

if ($Ports | Group-Object BaseName | Where-Object Count -GT 1) {
    throw 'The pack has multiple bundles for the same plugin.'
}

function Test-VyperiaBundle([string] $File) {
    if ([IO.Path]::GetExtension($File) -eq '.js') {
        return [bool]([IO.File]::ReadLines($File) | Select-Object -First 8 | Where-Object { $_ -eq '// @author Vyperia' })
    }
    $bytes = [IO.File]::ReadAllBytes($File)
    if ($bytes.Length -lt 8 -or [BitConverter]::ToString($bytes, 0, 8) -ne '00-61-73-6D-0D-00-01-00') { return $false }
    $header = [Text.Encoding]::UTF8.GetString($bytes, 8, [Math]::Min(4096, $bytes.Length - 8))
    return $header.Contains('sunbird:manifest{') -and $header.Contains('"description":"Port to Discord Phoenix (Rust). Original by ')
}

foreach ($Port in $Ports) {
    if (-not (Test-VyperiaBundle $Port.FullName)) { throw "Invalid Vyperia bundle $($Port.Name)." }
    $Out = Join-Path $PluginPath $Port.Name
    $OtherFormat = if ($Port.Extension -eq '.wasm') { '.js' } else { '.wasm' }
    if (Test-Path -LiteralPath (Join-Path $PluginPath ($Port.BaseName + $OtherFormat))) {
        throw "An installed plugin already uses $($Port.BaseName) in another format."
    }
    if (-not (Test-Path -LiteralPath $Out)) { continue }
    if ((Get-FileHash -LiteralPath $Port.FullName).Hash -eq (Get-FileHash -LiteralPath $Out).Hash) { continue }
    if (-not (Test-VyperiaBundle $Out)) {
        throw "A different plugin already uses the name $($Port.Name)."
    }
}

if ($PSCmdlet.ShouldProcess($PluginPath, "Install $($Ports.Count) Vyperia ports")) {
    [void][IO.Directory]::CreateDirectory($PluginPath)
    foreach ($Port in $Ports) {
        $Out = Join-Path $PluginPath $Port.Name
        $Staged = Join-Path $PluginPath ('.vyperia-' + [Guid]::NewGuid().ToString('N') + '.tmp')
        try {
            [IO.File]::Copy($Port.FullName, $Staged)
            if (Test-Path -LiteralPath $Out) {
                $Backup = $Staged + '.old'
                [IO.File]::Replace($Staged, $Out, $Backup)
                [IO.File]::Delete($Backup)
            } else {
                [IO.File]::Move($Staged, $Out)
            }
        } finally {
            if (Test-Path -LiteralPath $Staged) { [IO.File]::Delete($Staged) }
        }
    }
    Write-Output "Installed $($Ports.Count) Vyperia plugins. Reopen Phoenix and enable the ports you want in Settings > Sunbird."
}
