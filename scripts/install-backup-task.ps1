param([string]$TaskName = 'LS-Embalagens-Backup')
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$envPath = Join-Path $projectRoot '.env'
if (-not (Test-Path -LiteralPath $envPath)) { throw 'Configure o arquivo .env antes de instalar a tarefa.' }
$configuration = Get-Content -LiteralPath $envPath -Raw
if ($configuration -notmatch '(?m)^BACKUP_DIR=.+$' -or $configuration -notmatch '(?m)^BACKUP_ENCRYPTION_KEY=.+$') { throw 'Configure BACKUP_DIR e BACKUP_ENCRYPTION_KEY em .env.' }
$nodePath = (Get-Command node -ErrorAction Stop).Source
$backupScript = Join-Path $projectRoot 'scripts/backup.cjs'
$taskAction = New-ScheduledTaskAction -Execute $nodePath -Argument "--env-file=`"$envPath`" `"$backupScript`"" -WorkingDirectory $projectRoot
$taskTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30)
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -Hidden
Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $taskTrigger -Settings $taskSettings -Description 'Cópia criptografada do financeiro a cada 30 minutos. Requer computador ligado e destino disponível.' -Force
