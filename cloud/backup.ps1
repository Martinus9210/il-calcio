param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
if (!$env:PGHOST -or !$env:PGUSER -or !$env:PGDATABASE) {throw 'Configure PGHOST, PGUSER and PGDATABASE'}
$env:PGSSLMODE='verify-full'
$target=Join-Path (Resolve-Path -LiteralPath $Destination).Path ("calcio-"+(Get-Date -Format yyyyMMdd-HHmmssfff)+".dump")
pg_dump --no-password --format=custom --schema=il_calcio --file=$target
if ($LASTEXITCODE -ne 0) {throw 'Dump failed'}
pg_restore --list $target | Out-Null
if ($LASTEXITCODE -ne 0) {throw 'Invalid dump'}
Get-FileHash -LiteralPath $target
