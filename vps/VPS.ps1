#requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet('Diagnostico','Actualizar','Instalar','CambiarClave','Estado','Detener','Iniciar','Retirar')]
    [string]$Accion = 'Diagnostico',
    [switch]$ActualizarRelay,
    [switch]$BaseNueva,
    [string]$OrigenExtra = ''
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$base = 'C:\HDF-SERVER'
$caddyDir = 'C:\caddy'
$caddy = Join-Path $caddyDir 'caddy_windows_amd64.exe'
$caddyfile = Join-Path $caddyDir 'Caddyfile'
$relay = Join-Path $base 'multiplayer.mjs'
$api = Join-Path $base 'api.mjs'
$datos = Join-Path $base 'datos'
$source = Join-Path $PSScriptRoot 'gestion'
$pack = Join-Path $PSScriptRoot 'HDF-SERVER'
$control = Join-Path $env:ProgramData 'HDF-Online-v1'
$flag = Join-Path $control 'detener.flag'
$logs = Join-Path $control 'logs'
$taskName = 'HDF-Online-v1'
$description = 'Supervisor HDF Online v1 (API, relay y Caddy)'
$origins = 'https://apidatabase.zap.cloud,https://bulletstromroyalemultiplayer.zap.cloud,https://tauri.localhost,http://tauri.localhost,tauri://localhost'
if ($OrigenExtra) {
    if ($OrigenExtra -notmatch '^(https?|tauri)://[a-zA-Z0-9.-]+(:[0-9]{1,5})?$') { throw 'OrigenExtra debe ser un origen exacto sin ruta ni barra final.' }
    $origins += ',' + $OrigenExtra
}
$nodeCmd = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$nodeExe = if ($nodeCmd) { $nodeCmd.Source } else { '' }

function Require-Admin {
    $user = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not ([Security.Principal.WindowsPrincipal]::new($user)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Abre Windows PowerShell como administrador.'
    }
}
function Require-File([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "Falta $Path. Revisa el nombre real, incluida la extension .txt, en Diagnostico."
    }
}
function Assert-Firma {
    if (-not (Test-Path -LiteralPath (Join-Path $control 'ojo-firma.pem')) -and -not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'firma\ojo-firma.pem'))) {
        throw "Falta la clave de firma. Copia tu ojo-firma.pem en $PSScriptRoot\firma y repite. No se ha cambiado nada."
    }
}
function Invoke-Checked([string]$Program,[string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Fallo $Program con codigo $LASTEXITCODE." }
}
function Get-Listeners {
    Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object { $_.LocalPort -in @(80,443,2019,7777,8080) } |
        Sort-Object LocalPort | Select-Object LocalAddress,LocalPort,OwningProcess,@{Name='Proceso';Expression={
            (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ProcessName -ErrorAction SilentlyContinue)
        }}
}
function Test-Endpoint([int]$Port) {
    try {
        $r = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 3 -Method Get -ErrorAction Stop
        if ($Port -eq 7777) { return ($r.ok -eq $true -and $r.service -eq 'HDF Multiplayer Relay') }
        return ($r.ok -eq $true)
    } catch { return $false }
}
function Get-HdfTask {
    $task = Get-ScheduledTask -TaskPath '\' -ErrorAction Stop | Where-Object { $_.TaskName -eq $taskName }
    if ($task -and $task.Description -ne $description) { throw "Ya existe otra tarea llamada $taskName. No se modifica." }
    return $task
}
function Show-State {
    $task = Get-HdfTask
    if ($task) {
        $task | Select-Object TaskName,State | Format-Table -AutoSize | Out-Host
        Get-ScheduledTaskInfo -TaskName $taskName -TaskPath '\' | Select-Object LastRunTime,LastTaskResult | Format-List | Out-Host
    } else { Write-Host 'Tarea HDF aun no registrada.' }
    Get-Listeners | Format-Table -AutoSize | Out-Host
    foreach ($port in @(8080,7777)) { Write-Host ("GET local :{0}/health -> {1}" -f $port,(Test-Endpoint $port)) }
    $log = Join-Path $logs 'supervisor.log'
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 12 -Encoding UTF8 }
}
function Assert-Node {
    if (-not $nodeExe) { throw 'No se encuentra node.exe en PATH. Instala Node 24+ para todos los usuarios.' }
    Invoke-Checked $nodeExe @('-e','if(Number(process.versions.node.split(''.'')[0])<24)process.exit(1);console.log(process.version)')
}
function Test-WsModule {
    Push-Location -LiteralPath $base
    try {
        Invoke-Checked $nodeExe @('--input-type=module','-e',"import {WebSocketServer,WebSocket} from 'ws'; if(!WebSocketServer || !WebSocket) process.exit(1); console.log('ws OK');")
    } catch {
        throw 'Fallo la importacion de ws. En C:\HDF-SERVER revisa package.json y ejecuta npm.cmd install ws@8 --omit=dev --ignore-scripts. Repite el diagnostico.'
    } finally { Pop-Location }
}
function Check-Relay {
    Require-File (Join-Path $pack 'multiplayer.mjs')
    if (-not (Test-Path -LiteralPath $base -PathType Container)) { throw "Falta el directorio $base." }
    Invoke-Checked $nodeExe @('--check',(Join-Path $pack 'multiplayer.mjs'))
    Test-WsModule
}
function Check-Api {
    Require-File $api
    Require-File (Join-Path $base 'esquema.sql')
    Invoke-Checked $nodeExe @('--check',$api)
    Push-Location -LiteralPath $base
    try {
        # Ensaya el esquema en memoria. No se escribe en juego.sqlite3.
        Invoke-Checked $nodeExe @('--input-type=module','-e',"import {DatabaseSync} from 'node:sqlite'; import fs from 'node:fs'; const d=new DatabaseSync(':memory:');d.exec(fs.readFileSync('esquema.sql','utf8'));for(const t of ['cuentas','sesiones','guardados','versiones','objetos','movimientos','partidas']) d.prepare('SELECT * FROM '+t+' LIMIT 0');d.close();console.log('SQLite y esquema OK');")
    } finally { Pop-Location }
}
function Check-Caddy {
    Require-File $caddy
    Require-File $caddyfile
    Push-Location -LiteralPath $caddyDir
    try {
        Invoke-Checked $caddy @('validate','--config',$caddyfile,'--adapter','caddyfile')
        $conf = [IO.File]::ReadAllText($caddyfile)
        foreach ($pair in @('apidatabase.zap.cloud=8080','bulletstromroyalemultiplayer.zap.cloud=7777')) {
            $name,$port = $pair.Split('=')
            $pattern = '(?ms)^\s*' + [regex]::Escape($name) + '\s*\{[^}]*?^\s*reverse_proxy\s+127\.0\.0\.1:' + $port + '(?=\s|$)'
            if ($conf -notmatch $pattern) { Write-Warning "Verifica manualmente $name -> 127.0.0.1:$port en Caddyfile." }
        }
    } finally { Pop-Location }
}
function Set-LocalAccess([string]$Path,[string]$Rights) {
    $ace = '*S-1-5-19:' + $Rights
    Invoke-Checked "$env:SystemRoot\System32\icacls.exe" @($Path,'/grant',$ace,'/Q')
}
function Init-Control {
    $marker = Join-Path $control 'hdf-v1.txt'
    if (Test-Path -LiteralPath $control) {
        if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { throw "Ya existe $control sin identificador HDF. No se modifica." }
        if ((Get-Item -LiteralPath $control -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Directorio de control redirigido. Revisa la ruta.' }
    } else {
        # DACL privada desde la creacion. Administradores, SYSTEM y lectura para Local Service.
        $acl = [System.Security.AccessControl.DirectorySecurity]::new()
        $acl.SetSecurityDescriptorSddlForm('D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;LS)')
        [void][IO.Directory]::CreateDirectory($control,$acl)
        [IO.File]::WriteAllText($marker,$description)
    }
    $profilePath = Join-Path $control 'perfil'
    foreach ($dir in @($logs,$profilePath)) {
        [void][IO.Directory]::CreateDirectory($dir)
        Set-LocalAccess $dir '(OI)(CI)M'
    }
    # Caddy usa %APPDATA%\Caddy. Se copia el material TLS del usuario actual solo la primera vez.
    $dst = Join-Path $profilePath 'Caddy'
    $src = Join-Path $env:APPDATA 'Caddy'
    if (-not (Test-Path -LiteralPath $dst)) {
        if (Test-Path -LiteralPath (Join-Path $src 'certificates')) {
            $unrelated = @(Get-ChildItem -LiteralPath (Join-Path $src 'certificates') -Filter '*.key' -File -Recurse | Where-Object { $_.BaseName -notin @('apidatabase.zap.cloud','bulletstromroyalemultiplayer.zap.cloud','ojo-de-dios-hdf.zap.cloud') })
            if ($unrelated.Count) { throw 'El perfil Caddy contiene claves de otros dominios. No se copian. Revisa el almacenamiento de certificados.' }
            $temp = Join-Path $profilePath ('transfer-' + [guid]::NewGuid().ToString('N'))
            [void][IO.Directory]::CreateDirectory($temp)
            foreach ($item in @('certificates','acme','ocsp')) {
                $from = Join-Path $src $item
                if (Test-Path -LiteralPath $from -PathType Container) {
                    Copy-Item -LiteralPath $from -Destination (Join-Path $temp $item) -Recurse -Force
                }
            }
            Move-Item -LiteralPath $temp -Destination $dst
            Write-Host 'Material TLS copiado al perfil privado del servicio. No compartas ese directorio.'
        } else {
            Write-Warning 'No hay certificados en el perfil actual. Caddy gestionara los certificados al arrancar.'
        }
    }
    foreach ($file in @('supervisor.mjs','hijo.mjs')) {
        Copy-Item -LiteralPath (Join-Path $source $file) -Destination (Join-Path $control $file) -Force
    }
    $config = @{base=$base; caddy=$caddy; origins=$origins} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $control 'config.json'),$config,[Text.UTF8Encoding]::new($false))
}
function Start-Hdf {
    $task = Get-HdfTask
    if (-not $task) { throw 'Ejecuta primero -Accion Instalar.' }
    if (Test-Path -LiteralPath $flag) { Remove-Item -LiteralPath $flag -Force }
    if ($task.State -ne 'Running') {
        Enable-ScheduledTask -TaskName $taskName -TaskPath '\' | Out-Null
        Start-ScheduledTask -TaskName $taskName -TaskPath '\'
    }
    $until = (Get-Date).AddSeconds(40)
    do {
        Start-Sleep -Seconds 2
        $ports = @(Get-Listeners | Select-Object -ExpandProperty LocalPort)
        if (($ports -contains 443) -and (Test-Endpoint 8080) -and (Test-Endpoint 7777) -and ((Get-HdfTask).State -eq 'Running')) {
            Show-State
            Write-Host 'Puertos y salud local correctos. Comprobando las salas sin crear cuentas...'
            Invoke-Checked $nodeExe @((Join-Path $PSScriptRoot 'probar.mjs'),'--local')
            Write-Host 'Falta confirmar el acceso externo con probar.mjs desde otra PC.'
            return
        }
    } while ((Get-Date) -lt $until)
    Show-State
    throw "El inicio no se ha podido confirmar. Consulta $logs y el historial de la tarea. No lances copias en paralelo."
}
function Stop-Hdf {
    $task = Get-HdfTask
    if (-not $task) { throw 'Tarea no instalada.' }
    [IO.File]::WriteAllText($flag,'stop')
    for ($i=0; $i -lt 25; $i++) {
        $current = Get-HdfTask
        if ($current.State -notin @('Running','Queued')) {
            Disable-ScheduledTask -TaskName $taskName -TaskPath '\' | Out-Null
            Write-Host 'Supervisor detenido y tarea deshabilitada. Usa Iniciar para reactivarla.'
            return
        }
        Start-Sleep -Seconds 1
    }
    throw 'La tarea no confirmo la parada. Revisa Estado y los registros. No se han matado otros procesos.'
}

switch ($Accion) {
    'Diagnostico' {
        foreach ($dir in @($base,$caddyDir)) {
            Write-Host "=== $dir ==="
            if (Test-Path -LiteralPath $dir) {
                Get-ChildItem -Force -LiteralPath $dir | Select-Object Name,Length,LastWriteTime | Format-Table -AutoSize | Out-Host
            } else { Write-Warning "Falta $dir" }
        }
        Write-Host "Node: $nodeExe"
        foreach ($check in @('Assert-Node','Check-Api','Check-Relay','Check-Caddy')) {
            try { & $check } catch { Write-Warning $_.Exception.Message }
        }
        if (Test-Path -LiteralPath $relay -PathType Leaf) {
            try { Invoke-Checked $nodeExe @('--check',$relay) } catch { Write-Warning $_.Exception.Message }
        } else { Write-Warning "Falta $relay. Instalar lo copia desde el kit." }
        Show-State
    }
    'Estado' { Show-State }
    'CambiarClave' {
        Require-Admin
        Assert-Node
        $prev = Get-HdfTask
        if (-not $prev) { throw 'Falta la tarea HDF-Online-v1.' }
        $activo = Join-Path $control 'supervisor.mjs'
        if ((Get-FileHash -LiteralPath $activo).Hash -ne (Get-FileHash -LiteralPath (Join-Path $source 'supervisor.mjs')).Hash) {
            throw 'Usa primero -Accion Actualizar con esta version.'
        }
        & $nodeExe (Join-Path $source 'acceso.mjs') --renovar
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo cambiar el acceso.' }
        if ($prev.State -eq 'Running') {
            Stop-Hdf
            Start-Hdf
            Invoke-Checked $nodeExe @((Join-Path $source 'verificar-local.mjs'))
            Write-Host 'Nueva clave activa. Las sesiones anteriores han caducado.'
        } else { Write-Host 'La tarea estaba detenida. La nueva clave se aplicara al iniciar.' }
    }
    'Actualizar' {
        Require-Admin
        Assert-Node
        Assert-Firma
        $prev = Get-HdfTask
        if (-not $prev) { throw 'No se encontro HDF-Online-v1. Revisa la instalacion original.' }
        if ($BaseNueva) { throw 'Una actualizacion no admite -BaseNueva.' }
        Require-File (Join-Path $datos 'juego.sqlite3')
        Require-File (Join-Path $control 'ojo-acceso.json')
        $supervisor = Join-Path $control 'supervisor.mjs'
        $ojo = Join-Path $base 'ojo.mjs'
        $web = Join-Path $base 'ojo-web'
        foreach ($p in @($api,$relay,$caddyfile,$supervisor,(Join-Path $control 'hdf-v1.txt'))) { Require-File $p }
        foreach ($p in @($control,$base,$caddyDir,$datos,$web)) {
            if ((Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Revisa la ruta redirigida $p" }
        }
        $actual = [IO.File]::ReadAllText((Join-Path $control 'config.json')) | ConvertFrom-Json
        if (($actual.base -ne $base) -or ($actual.caddy -ne $caddy)) { throw 'La tarea usa rutas diferentes. No se modifica.' }
        $known = (Get-FileHash -LiteralPath $supervisor).Hash
        $newHash = (Get-FileHash -LiteralPath (Join-Path $source 'supervisor.mjs')).Hash
        if (($known -ne '3763f87f5983ff9be5a9cdff8e9f3550cb2022fd3b445c10981fab0975cb0b24') -and ($known -ne '6902a8044a52f3aead0e0599dee5658623771b56b7137a43455693892b7d5dfe') -and ($known -ne 'b53570f48e8b845c9aa745a5c5e473364283651f60377e9866b3ae64926420fc') -and ($known -ne $newHash)) {
            throw 'Supervisor distinto de HDF-Reparado. Se conserva la version instalada.'
        }
        Invoke-Checked $nodeExe @((Join-Path $PSScriptRoot 'comprobar.mjs'))
        & $nodeExe (Join-Path $source 'acceso.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo preparar el acceso de Ojo de Dios.' }
        $archivos = @($api,$relay,$caddyfile,$supervisor)
        if (Test-Path -LiteralPath $ojo) { $archivos += $ojo }
        $copia = Join-Path $control ('antes-ojo-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
        [void][IO.Directory]::CreateDirectory($copia)
        foreach ($p in $archivos) { Copy-Item -LiteralPath $p -Destination (Join-Path $copia ([IO.Path]::GetFileName($p))) -ErrorAction Stop }
        $webNueva = Join-Path $PSScriptRoot 'ojo-web'
        Require-File (Join-Path $webNueva 'index.html')
        $copiaWeb = Join-Path $copia 'ojo-web'
        if (Test-Path -LiteralPath $web) { Copy-Item -LiteralPath $web -Destination $copiaWeb -Recurse -ErrorAction Stop }
        $modulos = Join-Path $base 'control'
        $copiaModulos = Join-Path $copia 'control'
        if (Test-Path -LiteralPath $modulos) { Copy-Item -LiteralPath $modulos -Destination $copiaModulos -Recurse -ErrorAction Stop }
        Write-Host "Copia de los programas en $copia"
        $encendida = ($prev.State -eq 'Running')
        Stop-Hdf
        try {
            $ocupados = @(Get-Listeners)
            if ($ocupados.Count) { throw 'Hay un puerto ocupado. Consulta Estado.' }
            Invoke-Checked $nodeExe @((Join-Path $source 'preparar.mjs'))
            Copy-Item -LiteralPath (Join-Path $source 'supervisor.mjs') -Destination $supervisor -Force
            [void][IO.Directory]::CreateDirectory($web)
            Copy-Item -Path (Join-Path $webNueva '*') -Destination $web -Recurse -Force
            Set-LocalAccess $web '(OI)(CI)RX'
            Set-LocalAccess (Join-Path $base 'control') '(OI)(CI)RX'
            # Clave maestra de la boveda y clave de firma, en el directorio privado. Nunca se sobrescriben.
            Invoke-Checked $nodeExe @((Join-Path $source 'claves.mjs'),$control)
            foreach ($p in @($api,$relay,$caddyfile,$ojo)) { Set-LocalAccess $p 'RX' }
            Check-Caddy
            Start-Hdf
            Invoke-Checked $nodeExe @((Join-Path $source 'verificar-local.mjs'))
            Write-Host 'SERVIDOR ACTUALIZADO. Netlify autorizado en la API local.'
        } catch {
            $fallo = $_.Exception.Message
            Write-Warning "Se intentara recuperar el servicio anterior. $fallo"
            Stop-Hdf
            foreach ($p in $archivos) {
                Copy-Item -LiteralPath (Join-Path $copia ([IO.Path]::GetFileName($p))) -Destination $p -Force
                Set-LocalAccess $p 'RX'
            }
            if (Test-Path -LiteralPath $copiaModulos) { Copy-Item -Path (Join-Path $copiaModulos '*') -Destination $modulos -Recurse -Force }
            if (Test-Path -LiteralPath $copiaWeb) { Copy-Item -Path (Join-Path $copiaWeb '*') -Destination $web -Recurse -Force }
            if ($encendida) { Start-Hdf }
            throw "No se completo la actualizacion. $fallo"
        }
        Write-Host 'Comprobando HTTPS publico sin usar la clave...'
        & $nodeExe (Join-Path $PSScriptRoot 'verificar-netlify.mjs')
        if ($LASTEXITCODE -ne 0) { Write-Warning 'La API local funciona. Repite verificar-netlify.mjs desde tu PC y revisa el resultado.' }
    }
    'Instalar' {
        Require-Admin
        Assert-Firma
        if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Ejecuta el instalador con powershell.exe (Windows PowerShell 5.1).' }
        $task = Get-HdfTask
        if ($task -and $task.State -in @('Running','Queued')) { throw 'Tarea activa. Usa Estado, o Detener para actualizar.' }
        Assert-Node
        foreach ($file in @('supervisor.mjs','hijo.mjs','preparar.mjs')) { Invoke-Checked $nodeExe @('--check',(Join-Path $source $file)) }
        if ($env:DATOS -and ([IO.Path]::GetFullPath($env:DATOS).TrimEnd('\') -ne $datos)) {
            throw "DATOS apunta a $env:DATOS. Comprueba la ubicacion de las cuentas antes de instalar."
        }
        $busy = @(Get-Listeners)
        if ($busy.Count) {
            $busy | Format-Table -AutoSize | Out-Host
            throw 'Hay puertos ocupados. Cierra con Ctrl+C solo las consolas manuales de API, relay y Caddy de HDF. Repite Instalar.'
        }
        Invoke-Checked $nodeExe @((Join-Path $PSScriptRoot 'comprobar.mjs'))
        $prep = @((Join-Path $source 'preparar.mjs'))
        if ($BaseNueva) { $prep += '--nueva' }
        if ($ActualizarRelay) { $prep += '--actualizar' }
        Invoke-Checked $nodeExe $prep
        Check-Api
        Check-Relay
        Check-Caddy
        Init-Control
        & $nodeExe (Join-Path $source 'acceso.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo preparar el acceso de Ojo de Dios.' }
        Invoke-Checked $nodeExe @((Join-Path $source 'acceso.mjs'),'--retirar-anterior')
        $web = Join-Path $base 'ojo-web'
        [void][IO.Directory]::CreateDirectory($web)
        Set-LocalAccess $web '(OI)(CI)RX'
        Set-LocalAccess (Join-Path $base 'ojo.mjs') 'RX'
        Copy-Item -Path (Join-Path $PSScriptRoot 'ojo-web\*') -Destination $web -Recurse -Force
        Set-LocalAccess (Join-Path $base 'control') '(OI)(CI)RX'
        Invoke-Checked $nodeExe @((Join-Path $source 'claves.mjs'),$control)
        [void][IO.Directory]::CreateDirectory($datos)
        Set-LocalAccess $base 'RX'
        foreach ($file in @($api,$relay,(Join-Path $base 'esquema.sql'),$caddyDir,$caddy,$caddyfile)) { Set-LocalAccess $file 'RX' }
        foreach ($file in @('package.json','package-lock.json')) {
            $p = Join-Path $base $file
            if (Test-Path -LiteralPath $p) { Set-LocalAccess $p 'R' }
        }
        $modules = Join-Path $base 'node_modules'
        if (Test-Path -LiteralPath $modules) { Set-LocalAccess $modules '(OI)(CI)RX' }
        Set-LocalAccess $datos '(OI)(CI)M'
        $lsSid = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-19')
        $lsAccount = $lsSid.Translate([System.Security.Principal.NTAccount]).Value
        $principal = New-ScheduledTaskPrincipal -UserId $lsAccount -LogonType ServiceAccount
        $trigger = New-ScheduledTaskTrigger -AtStartup
        $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
        $arg = '"' + (Join-Path $control 'supervisor.mjs') + '"'
        $action = New-ScheduledTaskAction -Execute $nodeExe -Argument $arg -WorkingDirectory $control
        Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Description $description -Principal $principal -Trigger $trigger -Settings $settings -Action $action -Force | Out-Null
        Start-Hdf
        Invoke-Checked $nodeExe @((Join-Path $source 'verificar-local.mjs'))
    }
    'Iniciar' { Require-Admin; Start-Hdf }
    'Detener' { Require-Admin; Stop-Hdf }
    'Retirar' {
        Require-Admin
        Stop-Hdf
        Unregister-ScheduledTask -TaskName $taskName -TaskPath '\' -Confirm:$false
        Write-Host 'Tarea retirada. Se conservan archivos, permisos, certificados y datos.'
    }
}
