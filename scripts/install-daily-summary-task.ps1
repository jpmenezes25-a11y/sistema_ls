param([string]$TaskName = 'LS-Embalagens-Resumo-Diario')
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$envPath = Join-Path $projectRoot '.env'
if (-not (Test-Path -LiteralPath $envPath)) { throw 'Configure o arquivo .env antes de instalar a tarefa.' }
if ((Get-TimeZone).Id -ne 'E. South America Standard Time') {
  throw 'Configure o fuso horário do Windows para Brasília (E. South America Standard Time) antes de instalar a tarefa das 7h.'
}
$nodePath = (Get-Command node -ErrorAction Stop).Source
$summaryScript = Join-Path $projectRoot 'scripts/send-daily-summary.cjs'
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'dist/finance/daily-summary.service.js'))) {
  throw 'Execute npm.cmd run build antes de instalar a tarefa.'
}
& $nodePath "--env-file=$envPath" $summaryScript --check
if ($LASTEXITCODE -ne 0) { throw 'Preencha a configuração do resumo diário em .env antes de agendar.' }
$taskAction = New-ScheduledTaskAction -Execute $nodePath -Argument "--env-file=`"$envPath`" `"$summaryScript`"" -WorkingDirectory $projectRoot
$taskTrigger = New-ScheduledTaskTrigger -Daily -At '07:00'
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew -Hidden
$taskPrincipal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $taskAction -Trigger $taskTrigger -Settings $taskSettings -Principal $taskPrincipal -Description 'Resumo diário das contas a pagar e a receber às 7h de Brasília. Requer usuário conectado, computador ligado, banco e Brevo disponíveis.' -Force
