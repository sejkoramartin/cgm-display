@echo off
rem CGM Display installer - https://github.com/sejkoramartin/cgm-display
rem Everything runs on this computer and talks only to nodejs.org, npmjs.org, GitHub and Cloudflare.
setlocal
title CGM Display
chcp 65001 >nul
set "CGM_SELF=%~f0"
powershell -NoLogo -NoProfile -Command "$t=[IO.File]::ReadAllText($env:CGM_SELF,[Text.Encoding]::UTF8); & ([ScriptBlock]::Create($t.Substring($t.IndexOf('#'+'PS-START'))))"
echo.
pause
exit /b
#PS-START
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Windows.Forms

$NodeVersion = 'v22.24.0'
$WranglerVersion = '4.177.0'
$App = 'cgm-display'
$CodeUrl = 'https://github.com/sejkoramartin/cgm-display/releases/latest/download/worker.js'
$Work = Join-Path $env:LOCALAPPDATA 'cgm-display-installer'
$env:NO_COLOR = '1'
$env:WRANGLER_HIDE_BANNER = 'true'

$cs = @{
  start      = "Tenhle program nainstaluje CGM Display do tvého účtu na Cloudflare. Trvá to asi 5 minut.`n`nPokračovat?"
  account    = "Máš už účet na Cloudflare?`n`nAno = přihlásíš se`nNe = pomůžu ti ho založit (je zdarma)"
  signup     = "Teď se otevře stránka Cloudflare v angličtině.`n`n1. Zadej svůj e-mail a vymysli si heslo. Nebo klepni na Google či Apple.`n2. Klepni na modré tlačítko Sign up.`n3. Otevři svůj e-mail a klepni na odkaz, který ti Cloudflare pošle. Bez toho instalace neprojde.`n`nJestli se Cloudflare zeptá na doménu nebo placený tarif, nic nevyplňuj.`n`nTohle okno nech otevřené a klepni na OK."
  signupdone = "Účet je založený a e-mail potvrzený?`n`nKlepni na OK, až to bude hotové."
  login      = "Teď se otevře prohlížeč. Přihlas se, pokud to bude chtít, a klepni na modré tlačítko Allow (Authorize).`n`nPak se vrať sem, instalace bude pokračovat sama."
  useacc     = "Na tomhle počítači už je přihlášený účet Cloudflare:`n`n{0}`n`nPoužít ho?"
  pick       = 'Máš víc účtů. Napiš číslo toho, do kterého se má instalovat, a stiskni Enter'
  prepare    = 'Připravuji instalaci (stahuje se asi 100 MB, chvilku to trvá)...'
  tools      = 'Stahuji nástroj Cloudflare...'
  waiting    = 'Čekám na povolení v prohlížeči...'
  exists     = "Aplikace cgm-display už v tomhle účtu je. Nahradit ji nejnovější verzí?`n`nTvoje nastavení a zdroje zůstanou."
  deploy     = 'Nahrávám aplikaci...'
  question   = 'Kdyby se tu objevila anglická otázka: napiš Y a stiskni Enter. Když chce název (subdomain), napiš třeba svoje příjmení bez háčků a čárek.'
  failed     = "Nahrání se nepovedlo.`n`nNejčastěji chybí potvrzený e-mail. Najdi zprávu od Cloudflare, klepni v ní na odkaz a zkus to znovu."
  key        = 'Ukládám šifrovací klíč...'
  wait       = 'Čekám, až se aplikace spustí (může to trvat i pár minut)...'
  done       = "Hotovo, aplikace běží!`n`n{0}`n`nAdresu máš zkopírovanou, ulož si ji. Teď se otevře a HNED si nastav heslo. Dokud ho nenastavíš, může to udělat kdokoli, kdo adresu otevře."
  donenourl  = 'Hotovo. Adresu aplikace najdeš na Cloudflare: Workers & Pages, cgm-display, tlačítko Visit. Hned si tam nastav heslo.'
  error      = "Instalace se nepovedla.`n`n{0}`n`nVyfoť tohle okno i černé okno za ním a pošli to tomu, kdo ti pomáhá."
  badhash    = 'Stažený soubor je poškozený. Zkus to znovu.'
  code       = 'příkaz skončil chybou'
}
$en = @{
  start      = "This program installs CGM Display in your Cloudflare account. It takes about 5 minutes.`n`nContinue?"
  account    = "Do you have a Cloudflare account?`n`nYes = you sign in`nNo = I'll help you create one (it's free)"
  signup     = "The Cloudflare page opens now.`n`n1. Enter your email and choose a password. Or select Google or Apple.`n2. Select the blue Sign up button.`n3. Open your email and select the link from Cloudflare. The installation can't finish without it.`n`nIf Cloudflare asks for a domain or a paid plan, leave it empty.`n`nKeep this window open and select OK."
  signupdone = "Is the account created and the email confirmed?`n`nSelect OK when it is."
  login      = "Your browser opens now. Sign in if it asks you to, then select the blue Allow (Authorize) button.`n`nCome back here afterwards. The installation continues by itself."
  useacc     = "This computer is already signed in to Cloudflare:`n`n{0}`n`nUse this account?"
  pick       = 'You have several accounts. Type the number of the one to install to and press Enter'
  prepare    = 'Preparing (about 100 MB to download, this takes a while)...'
  tools      = 'Downloading the Cloudflare tool...'
  waiting    = 'Waiting for your approval in the browser...'
  exists     = "The app cgm-display is already in this account. Replace it with the newest version?`n`nYour settings and sources stay."
  deploy     = 'Uploading the app...'
  question   = 'If a question appears here, type Y and press Enter. If it asks for a name (subdomain), type for example your last name.'
  failed     = "The upload failed.`n`nMost often the email isn't confirmed yet. Find the message from Cloudflare, select the link in it and try again."
  key        = 'Saving the encryption key...'
  wait       = 'Waiting for the app to start (this can take a few minutes)...'
  done       = "Done, the app is running!`n`n{0}`n`nThe address is copied, so save it. It opens now. Set your password RIGHT AWAY. Until you do, anyone who opens the address can."
  donenourl  = 'Done. Find the address of your app on Cloudflare: Workers & Pages, cgm-display, the Visit button. Set your password there right away.'
  error      = "The installation failed.`n`n{0}`n`nTake a picture of this window and the black window behind it, and send it to the person helping you."
  badhash    = 'The downloaded file is damaged. Please try again.'
  code       = 'the command failed'
}
$T = $en
if (@('cs', 'sk') -contains (Get-UICulture).TwoLetterISOLanguageName) { $T = $cs }

function Show-Box([string]$Text, [string]$Buttons, [string]$Icon) {
  # The invisible owner keeps the question above the browser window.
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  try { return [string][System.Windows.Forms.MessageBox]::Show($owner, $Text, 'CGM Display', $Buttons, $Icon) }
  finally { $owner.Dispose() }
}
function Say([string]$Text) { Write-Host ''; Write-Host ('  ' + $Text) -ForegroundColor Cyan }

# Runs the Cloudflare tool in this window, so it can ask questions. Returns its exit code.
function Invoke-Wrangler([string]$Arguments) {
  $p = Start-Process -FilePath $Node -ArgumentList ('"' + $Wrangler + '" ' + $Arguments) -WorkingDirectory $Work -NoNewWindow -Wait -PassThru
  return $p.ExitCode
}
# Runs it quietly and returns the JSON it prints, or $null when it fails.
function Read-Wrangler([string[]]$Arguments) {
  $ErrorActionPreference = 'Continue'
  $out = (& $Node $Wrangler @Arguments 2>$null | Out-String)
  if ($LASTEXITCODE -ne 0) { return $null }
  $start = [regex]::Match($out, '(?m)^\s*[\[{]')
  if (-not $start.Success) { return $null }
  return ,(ConvertFrom-Json $out.Substring($start.Index))
}

$signedInHere = $false
try {
  if ((Show-Box $T.start 'OKCancel' 'Information') -ne 'OK') { return }

  if ((Show-Box $T.account 'YesNo' 'Question') -eq 'No') {
    [void](Show-Box $T.signup 'OK' 'Information')
    Start-Process 'https://dash.cloudflare.com/sign-up'
    if ((Show-Box $T.signupdone 'OKCancel' 'Information') -ne 'OK') { return }
  }

  # --- Tools: a private copy of Node.js and wrangler, removed at the end ---
  Say $T.prepare
  if (Test-Path $Work) { Remove-Item $Work -Recurse -Force }
  [void](New-Item -ItemType Directory -Path $Work)
  Set-Location $Work
  $zip = "node-$NodeVersion-win-x64.zip"
  $base = "https://nodejs.org/dist/$NodeVersion"
  Invoke-WebRequest "$base/$zip" -OutFile (Join-Path $Work $zip) -UseBasicParsing
  Invoke-WebRequest "$base/SHASUMS256.txt" -OutFile (Join-Path $Work 'sums.txt') -UseBasicParsing
  $line = Get-Content (Join-Path $Work 'sums.txt') | Where-Object { $_.EndsWith("  $zip") } | Select-Object -First 1
  $hash = (Get-FileHash (Join-Path $Work $zip) -Algorithm SHA256).Hash
  if (-not $line -or $line.Split(' ')[0] -ne $hash) { throw $T.badhash }
  if (Get-Command tar.exe -ErrorAction SilentlyContinue) { & tar.exe -xf $zip }
  else { Expand-Archive (Join-Path $Work $zip) $Work }
  $nodeDir = Join-Path $Work "node-$NodeVersion-win-x64"
  $Node = Join-Path $nodeDir 'node.exe'
  $env:Path = "$nodeDir;$env:Path"

  Say $T.tools
  [IO.File]::WriteAllText((Join-Path $Work 'package.json'), '{"private":true}')
  $npm = Join-Path $nodeDir 'node_modules\npm\bin\npm-cli.js'
  $p = Start-Process -FilePath $Node -ArgumentList ('"' + $npm + "`" install wrangler@$WranglerVersion --no-audit --no-fund --loglevel=error") -WorkingDirectory $Work -NoNewWindow -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "npm: $($T.code)" }
  $Wrangler = Join-Path $Work 'node_modules\wrangler\bin\wrangler.js'
  Invoke-WebRequest $CodeUrl -OutFile (Join-Path $Work 'worker.js') -UseBasicParsing

  # --- Sign in ---
  $me = Read-Wrangler @('whoami', '--json')
  if ($me -and (Show-Box ($T.useacc -f $me.email) 'YesNo' 'Question') -eq 'No') {
    [void](Invoke-Wrangler 'logout')
    $me = $null
  }
  if (-not $me) {
    [void](Show-Box $T.login 'OK' 'Information')
    Say $T.waiting
    if ((Invoke-Wrangler 'login --scopes account:read user:read workers:write workers_scripts:write d1:write') -ne 0) { throw "login: $($T.code)" }
    $signedInHere = $true
    $me = Read-Wrangler @('whoami', '--json')
  }
  $accounts = @($me.accounts)
  if (-not $me -or $accounts.Count -eq 0) { throw "whoami: $($T.code)" }
  $account = $accounts[0]
  if ($accounts.Count -gt 1) {
    Write-Host ''
    for ($i = 0; $i -lt $accounts.Count; $i++) { Write-Host "  $($i + 1). $($accounts[$i].name)" }
    do { $n = 0; $ok = [int]::TryParse((Read-Host "  $($T.pick)"), [ref]$n) } until ($ok -and $n -ge 1 -and $n -le $accounts.Count)
    $account = $accounts[$n - 1]
  }
  $env:CLOUDFLARE_ACCOUNT_ID = $account.id

  # --- App and database ---
  $config = @{ name = $App; main = 'worker.js'; compatibility_date = '2026-05-01'; workers_dev = $true }
  $binding = @{ binding = 'DB'; database_name = $App }
  $configPath = Join-Path $Work 'wrangler.json'
  $config.d1_databases = @($binding)
  [IO.File]::WriteAllText($configPath, (ConvertTo-Json $config -Depth 5))
  # A database left from an earlier installation is used again, with its settings.
  $databases = Read-Wrangler @('d1', 'list', '--json')
  $found = @($databases | ForEach-Object { $_ } | Where-Object { $_.name -eq $App })
  if ($found.Count -gt 0) {
    $binding.database_id = $found[0].uuid
    [IO.File]::WriteAllText($configPath, (ConvertTo-Json $config -Depth 5))
  }
  # Listing the secrets works only when the app already exists.
  $secrets = Read-Wrangler @('secret', 'list', '--format', 'json')
  if ($null -ne $secrets -and (Show-Box $T.exists 'YesNo' 'Question') -eq 'No') { return }

  $report = Join-Path $Work 'result.ndjson'
  $env:WRANGLER_OUTPUT_FILE_PATH = $report
  while ($true) {
    Say $T.deploy
    Write-Host ('  ' + $T.question) -ForegroundColor DarkGray
    if ((Invoke-Wrangler 'deploy') -eq 0) { break }
    if ((Show-Box $T.failed 'RetryCancel' 'Warning') -ne 'Retry') { throw "deploy: $($T.code)" }
  }
  Remove-Item Env:\WRANGLER_OUTPUT_FILE_PATH

  # Asked again after the upload: a new key would make the saved logins unreadable,
  # so it is made only when it is certain that there is none.
  $secrets = Read-Wrangler @('secret', 'list', '--format', 'json')
  if ($null -eq $secrets) { throw "secret list: $($T.code)" }
  $names = @($secrets | ForEach-Object { $_ } | ForEach-Object { $_.name })
  if ($names -notcontains 'APP_SECRET') {
    # Made here, sent straight to Cloudflare, never shown or saved.
    Say $T.key
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    $ErrorActionPreference = 'Continue'
    $secret | & $Node $Wrangler secret put APP_SECRET 2>&1 | Out-Null
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { throw "secret: $($T.code)" }
  }

  # --- Address ---
  $url = $null
  if (Test-Path $report) {
    $match = [regex]::Match([IO.File]::ReadAllText($report), "https://$App\.[a-z0-9-]+\.workers\.dev")
    if ($match.Success) { $url = $match.Value }
  }
  if ($url) {
    Say $T.wait
    for ($i = 0; $i -lt 48; $i++) {
      try { if ($null -ne (Invoke-RestMethod "$url/api/auth/status" -TimeoutSec 10).setup) { break } } catch { }
      Start-Sleep -Seconds 5
    }
    Set-Clipboard $url
    [void](Show-Box ($T.done -f $url) 'OK' 'Information')
    Start-Process $url
    Write-Host ''
    Write-Host "  $url" -ForegroundColor Green
  } else {
    [void](Show-Box $T.donenourl 'OK' 'Information')
    Start-Process 'https://dash.cloudflare.com/?to=/:account/workers-and-pages'
  }
} catch {
  Write-Host ''
  Write-Host ('  ' + $_.Exception.Message) -ForegroundColor Red
  [void](Show-Box ($T.error -f $_.Exception.Message) 'OK' 'Error')
} finally {
  # Leaves nothing behind: signs out (only if it signed in) and removes the tools.
  if ($signedInHere) { [void](Invoke-Wrangler 'logout') }
  Set-Location $env:TEMP
  Remove-Item $Work -Recurse -Force -ErrorAction SilentlyContinue
}
