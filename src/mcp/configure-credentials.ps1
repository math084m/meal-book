param([switch]$Force)

$ErrorActionPreference = 'Stop'

if ([System.Environment]::OSVersion.Platform -ne [System.PlatformID]::Win32NT) {
    throw 'This credential setup requires Windows. On other platforms, provide the admin credentials as environment variables.'
}

$directory = Join-Path $env:LOCALAPPDATA 'MealBook'
$path = Join-Path $directory 'mcp-credentials.xml'
if ((Test-Path -LiteralPath $path) -and -not $Force) {
    throw 'Meal Book MCP credentials already exist. Re-run with -Force to replace them.'
}

$credential = Get-Credential -Message 'Enter your Meal Book admin email and password'
if (-not $credential -or [string]::IsNullOrWhiteSpace($credential.UserName) -or $credential.Password.Length -eq 0) {
    throw 'An admin email and password are required.'
}
if ($credential.UserName.Trim() -notmatch '^[^@\s\\]+@[^@\s\\]+$') {
    throw 'Enter your Meal Book admin email address as the username.'
}

New-Item -ItemType Directory -Path $directory -Force | Out-Null
$credential | Export-Clixml -LiteralPath $path
Write-Host 'Meal Book MCP credentials saved for this Windows account.'
