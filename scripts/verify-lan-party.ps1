param(
    [Parameter(Mandatory)][ValidateSet('Start', 'Doctor', 'Clean')][string]$Action,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{32}$')][string]$RunId,
    [ValidateRange(1024, 65535)][int]$Port = 8797
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$verification = Join-Path $repo '.wrangler/verification'
$runtime = Join-Path $verification "run-$RunId"
$evidence = Join-Path $verification "evidence/$RunId"
$manifest = Join-Path $runtime 'manifest.json'
$wrangler = Join-Path $repo 'node_modules/wrangler/bin/wrangler.js'
$origin = "http://127.0.0.1:$Port"
$slug = "verification-$RunId"
$title = 'Fictional LAN News Journey'

if ($Action -ne 'Start' -and (Test-Path -LiteralPath $manifest)) {
    $build = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
    if ($build.port -ne $Port) { throw 'Use the port selected at launch.' }
}

if ($Action -eq 'Doctor') {
    if (!$build) { throw 'Start the requested run before checking readiness.' }
    $health = Invoke-RestMethod "$origin/api/health" -TimeoutSec 5
    $page = Invoke-WebRequest $origin -TimeoutSec 5
    $asset = [regex]::Match($page.Content, '<script[^>]+src="(/assets/[^"]+\.js)"')
    if ($health.status -ne 'ok' -or !$asset.Success) { throw 'Worker or frontend is not ready.' }
    $bundle = Invoke-WebRequest ($origin + $asset.Groups[1].Value) -TimeoutSec 5
    if (!$bundle.Content.Contains($build.revision.Substring(0, 7))) { throw 'Frontend revision differs from this run.' }
    $articles = Invoke-RestMethod "$origin/api/news" -TimeoutSec 5
    if (@($articles.articles).Count -ne 1 -or $articles.articles[0].slug -ne $slug -or $articles.articles[0].title -ne $title) {
        throw 'D1 did not return the published fixture for this run.'
    }
    Write-Output "Ready: $origin | $($build.revision) | $title | $slug"
    return
}

$portProbe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
try { $portProbe.Start() }
catch { throw "Port $Port is busy. Stop only your own instance or select another port." }
finally { $portProbe.Stop() }

if ($Action -eq 'Clean') {
    if (Test-Path -LiteralPath $runtime) {
        $resolvedRuntime = (Resolve-Path -LiteralPath $runtime).Path
        $expectedParent = (Resolve-Path -LiteralPath $verification).Path
        if ((Split-Path -Parent $resolvedRuntime) -ne $expectedParent -or (Split-Path -Leaf $resolvedRuntime) -ne "run-$RunId") {
            throw 'Scratch path is outside the expected verification directory.'
        }
        foreach ($candidate in @((Join-Path $repo '.wrangler'), $verification, $runtime)) {
            if ((Get-Item -LiteralPath $candidate).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'Refusing to remove scratch through a filesystem link.'
            }
        }
        Remove-Item -LiteralPath $resolvedRuntime -Recurse -Force
        if (Test-Path -LiteralPath $runtime) { throw 'Scratch directory still exists.' }
    }
    Write-Output "Scratch absent and port closed. Evidence: $evidence"
    return
}

if (Test-Path -LiteralPath $runtime) { throw 'Choose a new run ID.' }
if (!(Test-Path -LiteralPath $wrangler)) { throw 'Install the locked dependencies with npm ci.' }
New-Item -ItemType Directory -Path $runtime, $evidence -Force | Out-Null
$config = Join-Path $runtime 'wrangler.json'
$state = Join-Path $runtime 'd1'
$assets = Join-Path $runtime 'dist'
$seed = Join-Path $runtime 'seed.sql'

Push-Location $repo
try {
    $revision = git rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Could not identify the checkout revision.' }
    @{ revision = $revision; port = $Port } | ConvertTo-Json | Set-Content -LiteralPath $manifest -Encoding utf8
    @{
        name = 'lan-party-verification'
        main = Join-Path $repo 'worker/index.ts'
        compatibility_date = '2026-10-11'
        vars = @{ AUTH_SESSION_MODE = 'local-only'; AUTH_PUBLIC_ORIGIN = $origin }
        assets = @{ directory = $assets; binding = 'ASSETS'; html_handling = 'none'; not_found_handling = 'none'; run_worker_first = @('/', '/index.html', '/api', '/api/*') }
        d1_databases = @(@{ binding = 'DB'; database_name = 'lan-party-verification'; database_id = [guid]::NewGuid().ToString(); migrations_dir = Join-Path $repo 'migrations' })
    } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $config -Encoding utf8
    @"
INSERT INTO news_articles (id, slug, title, content, excerpt, publication_status, created_at, updated_at, published_at, language)
VALUES ('$([guid]::NewGuid())', '$slug', '$title', 'Bring a fictional keyboard to the community room.', 'A fictional announcement for browser verification.', 'published', 1760000000, 1760000000, 1760000000, 'en'),
       ('$([guid]::NewGuid())', '$slug-draft', 'Fictional Private Draft', 'Draft verification fixture.', NULL, 'draft', 1760000000, 1760000000, NULL, 'en');
"@ | Set-Content -LiteralPath $seed -Encoding utf8

    npm run build -- --outDir $assets
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    node $wrangler d1 migrations apply lan-party-verification --config $config --local --persist-to $state
    if ($LASTEXITCODE -ne 0) { throw 'Local migrations failed.' }
    node $wrangler d1 execute lan-party-verification --config $config --local --persist-to $state --file $seed
    if ($LASTEXITCODE -ne 0) { throw 'Local fixture seed failed.' }
    Write-Output "Run: $RunId | $origin | Evidence: $evidence"
    node $wrangler dev --config $config --local --ip 127.0.0.1 --port $Port --inspector-port 0 --persist-to $state
    if ($LASTEXITCODE -ne 0) { throw 'Local Worker exited with an error.' }
} finally {
    Pop-Location
}
