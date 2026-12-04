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

$Ports = @(Get-ChildItem -LiteralPath $Source -Filter 'vyperia-*.js' -File)
if ($Ports.Count -eq 0) {
    throw 'No built Vyperia plugins were found.'
}

foreach ($Port in $Ports) {
    $Out = Join-Path $PluginPath $Port.Name
    if (-not (Test-Path -LiteralPath $Out)) { continue }
    if ((Get-FileHash -LiteralPath $Port.FullName).Hash -eq (Get-FileHash -LiteralPath $Out).Hash) { continue }
    if (-not ([IO.File]::ReadLines($Out) | Select-Object -First 8 | Where-Object { $_ -eq '// @author Vyperia' })) {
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
