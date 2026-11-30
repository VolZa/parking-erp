#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$ScriptPath = '',
    [string]$SourceRepository = 'D:\w\26\05\parking-erp',
    [string]$PublicRepository = 'D:\w\26\05\parking-erp-public'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $ScriptPath) { $ScriptPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts/sync-public.ps1' }
$tokens = $null
$parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($ScriptPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'PowerShell syntax errors' }
# Load only the script's own functions; its entry point never runs in this test process.
foreach ($function in $ast.FindAll({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] }, $false)) {
    Invoke-Expression $function.Extent.Text
}
$script:GitExecutable = (Get-Command git.exe -CommandType Application).Source
$passed = 0
function Assert([bool]$Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Check([string]$Name, [scriptblock]$Body) {
    & $Body
    $script:passed++
    Write-Host ("PASS: {0}" -f $Name)
}
function Must-Fail([scriptblock]$Body, [string]$Pattern) {
    $failed = $false
    try { & $Body | Out-Null } catch { $failed = $true; Assert ($_.Exception.Message -match $Pattern) 'Unexpected failure category' }
    Assert $failed 'Expected rejection'
}
function Write-Fixture([string]$Path, [string]$Content) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Path))
    [IO.File]::WriteAllText($Path, $Content, (New-Object Text.UTF8Encoding($false)))
}
function Metadata-Hash([string]$Root) {
    $items = foreach ($file in Get-ChildItem -LiteralPath (Join-Path $Root '.git') -Recurse -Force -File | Sort-Object FullName) {
        $file.FullName.Substring($Root.Length) + ':' + (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    }
    return $items -join '|'
}
function Run-Sync([string]$Source, [string]$Public, [switch]$ApplyFiles) {
    $argsList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $ScriptPath, '-SourcePath', $Source, '-PublicPath', $Public)
    if ($ApplyFiles) { $argsList += '-Apply' }
    $result = & "$PSHOME\powershell.exe" @argsList 2>&1
    if ($LASTEXITCODE -ne 0) { throw ('Sync process failed: ' + ($result -join "`n")) }
    return $result -join "`n"
}
$tempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$root = Join-Path $tempBase ('parking-sync-tests-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($root)
try {
    # Reuse existing commits only: no commit/commit-tree, pushes or new user-history edits.
    $source = Join-Path $root 'джерело з пробілами'
    $public = Join-Path $root 'публічний з пробілами'
    [void](Invoke-Git $SourceRepository @('clone', '--quiet', '--no-hardlinks', $SourceRepository, $source))
    [void](Invoke-Git $PublicRepository @('clone', '--quiet', '--no-hardlinks', $PublicRepository, $public))
    [void](Invoke-Git $public @('remote', 'set-url', 'origin', 'https://github.com/VolZa/parking-erp'))

    Check 'independent clean main repositories and expected origin' {
        [void](Assert-Repository $source $false)
        [void](Assert-Repository $public $true)
        Assert-SeparateHistory $source $public
    }
    Check 'shared private history is rejected' { Must-Fail { Assert-SeparateHistory $source $source } 'історія' }
    Check 'hidden dirty index flags rejected without changing any branch' {
        [void](Invoke-Git $source @('update-index', '--assume-unchanged', 'src/server/config.ts'))
        try { Must-Fail { Assert-Repository $source $false } 'assume-unchanged' }
        finally { [void](Invoke-Git $source @('update-index', '--no-assume-unchanged', 'src/server/config.ts')) }
    }
    Check 'source dirty state rejected' {
        $dirty = Join-Path $source 'dirty.txt'
        Write-Fixture $dirty 'temporary test file'
        try { Must-Fail { Assert-Repository $source $false } 'незбережені' } finally { [IO.File]::Delete($dirty) }
    }
    Check 'public dirty state rejected' {
        $dirty = Join-Path $public 'dirty.txt'
        Write-Fixture $dirty 'temporary test file'
        try { Must-Fail { Assert-Repository $public $true } 'незбережені' } finally { [IO.File]::Delete($dirty) }
    }
    Check 'wrong repository path rejected' {
        Must-Fail { Get-CanonicalDirectory (Join-Path $root 'missing') } 'не знайдено'
        Must-Fail { Assert-Repository $root $false } 'окремий'
    }
    Check 'wrong remote rejected without printing it' {
        [void](Invoke-Git $public @('remote', 'set-url', 'origin', 'https://example.invalid/wrong'))
        try { Must-Fail { Assert-Repository $public $true } 'Origin' }
        finally { [void](Invoke-Git $public @('remote', 'set-url', 'origin', 'https://github.com/VolZa/parking-erp')) }
    }
    Check 'archive HEAD excludes ignored local configuration; preview and apply preserve metadata' {
        Write-Fixture (Join-Path $source '.clasp.json') '{"local":"source-only"}'
        Write-Fixture (Join-Path $public '.clasp.json') '{"local":"public-only"}'
        $sourceMetadata = Metadata-Hash $source
        $publicMetadata = Metadata-Hash $public
        $before = Invoke-Git $public @('status', '--porcelain=v1', '--untracked-files=all')
        $preview = Run-Sync $source $public
        Assert ($preview -match 'Preview') 'Missing preview result'
        Assert ((Invoke-Git $public @('status', '--porcelain=v1', '--untracked-files=all')) -eq $before) 'Preview changed the public tree'
        Assert ((Metadata-Hash $public) -eq $publicMetadata) 'Preview changed public .git'
        $applyOutput = Run-Sync $source $public -ApplyFiles
        Assert ($applyOutput -match 'Apply') 'Missing apply result'
        Assert ((Metadata-Hash $source) -eq $sourceMetadata) 'Private .git changed'
        Assert ((Metadata-Hash $public) -eq $publicMetadata) 'Apply changed public .git/history/index'
        Assert ([IO.File]::ReadAllText((Join-Path $public '.clasp.json')) -eq '{"local":"public-only"}') 'Ignored local config overwritten'
    }

    # Test exact file plans using this disposable repository's object format; no new Git commits.
    $export = Join-Path $root 'експорт'
    [void][IO.Directory]::CreateDirectory($export)
    $same = 'sync-test/same.txt'
    $update = 'sync-test/update.txt'
    $remove = 'sync-test/remove.txt'
    foreach ($relative in @($same, $update, $remove)) { Write-Fixture (Get-ChildPath $public $relative) 'old' }
    $tracked = @{}
    foreach ($relative in @($same, $update, $remove)) { $tracked[$relative] = (Invoke-Git $public @('hash-object', '--no-filters', (Get-ChildPath $public $relative))).Trim() }
    $ids = New-Object 'System.Collections.Generic.HashSet[string]'
    Check 'identical content and LF/CRLF do not produce updates' {
        Write-Fixture (Get-ChildPath $export $same) 'old'
        $plan = Get-SyncPlan $public @{ $same = (Get-ChildPath $export $same) } @{ $same = $tracked[$same] }
        Assert (($plan.Add.Count + $plan.Update.Count + $plan.Delete.Count) -eq 0) 'Unnecessary changes'
        Write-Fixture (Get-ChildPath $public $same) "old`r`n"
        Write-Fixture (Get-ChildPath $export $same) "old`n"
        $blob = (Invoke-Git $public @('hash-object', '--no-filters', (Get-ChildPath $export $same))).Trim()
        $plan = Get-SyncPlan $public @{ $same = (Get-ChildPath $export $same) } @{ $same = $blob }
        Assert ($plan.Update.Count -eq 0) 'CRLF-only update'
        Write-Fixture (Get-ChildPath $public $same) 'old'
        Write-Fixture (Get-ChildPath $export $same) 'old'
    }
    Check 'new changed removed and Cyrillic files; untracked local file and .git preserved' {
        Write-Fixture (Get-ChildPath $export $update) 'updated'
        Write-Fixture (Get-ChildPath $export 'sync-test/new.txt') 'new'
        Write-Fixture (Get-ChildPath $export 'sync-test/кирилиця.txt') 'тест'
        Write-Fixture (Get-ChildPath $public 'sync-test/local-only.txt') 'keep'
        $files = Get-ExportFiles $export $ids
        $plan = Get-SyncPlan $public $files $tracked
        Assert ($plan.Add.Count -eq 2 -and $plan.Update.Count -eq 1 -and $plan.Delete.Count -eq 1) 'Incorrect plan'
        $before = Metadata-Hash $public
        Apply-SyncPlan $public $files $plan
        Assert (-not [IO.File]::Exists((Get-ChildPath $public $remove))) 'Removed tracked file retained'
        Assert ([IO.File]::ReadAllText((Get-ChildPath $public $update)) -eq 'updated') 'Update failed'
        Assert ([IO.File]::ReadAllText((Get-ChildPath $public 'sync-test/кирилиця.txt')) -eq 'тест') 'Unicode name/content failed'
        Assert ([IO.File]::ReadAllText((Get-ChildPath $public 'sync-test/local-only.txt')) -eq 'keep') 'Untracked file deleted'
        Assert ((Metadata-Hash $public) -eq $before) '.git changed'
    }
    Check 'untracked collision rejected before copying' {
        Must-Fail { Get-SyncPlan $public @{ 'sync-test/local-only.txt' = (Get-ChildPath $export $same) } @{} } 'Невідстежуваний'
    }
    Check 'confidential filenames and path traversal rejected' {
        $privateExport = Join-Path $root 'private-export'
        [void][IO.Directory]::CreateDirectory($privateExport)
        Write-Fixture (Join-Path $privateExport '.env') 'fixture'
        Must-Fail { Get-ExportFiles $privateExport $ids } '\.env'
        foreach ($relative in @('../bad', '.git/config', 'sub/.GIT/config', 'x:stream', 'folder\bad')) { Must-Fail { Assert-RelativePath $relative } 'Небезпеч' }
    }
    Check 'token and old private Id rejected without their values in diagnostics' {
        $secretExport = Join-Path $root 'secret-export'
        [void][IO.Directory]::CreateDirectory($secretExport)
        $fakeToken = 'ghp_' + ('T' * 30)
        $file = Join-Path $secretExport 'example.txt'
        Write-Fixture $file $fakeToken
        try { Get-ExportFiles $secretExport $ids | Out-Null; throw 'Token accepted' }
        catch { Assert ($_.Exception.Message -match 'example.txt' -and -not $_.Exception.Message.Contains($fakeToken)) 'Unsafe token diagnostics' }
        $old = 'old-test-book-' + ('X' * 30)
        [void]$ids.Add($old)
        Write-Fixture $file $old
        try { Get-ExportFiles $secretExport $ids | Out-Null; throw 'Old Id accepted' }
        catch { Assert ($_.Exception.Message -match 'example.txt' -and -not $_.Exception.Message.Contains($old)) 'Unsafe Id diagnostics' }
    }
    Check 'opaque private Ids and binary exports require manual review' {
        $opaqueExport = Join-Path $root 'opaque-export'
        [void][IO.Directory]::CreateDirectory($opaqueExport)
        $file = Join-Path $opaqueExport 'example.txt'
        Write-Fixture $file ('"' + ('Q' * 45) + '"')
        Must-Fail { Get-ExportFiles $opaqueExport $ids } 'конфіденційні'
        [IO.File]::WriteAllBytes($file, [byte[]]@(255, 0, 1))
        Must-Fail { Get-ExportFiles $opaqueExport $ids } 'Бінарний'
    }
    Write-Host ("Tests passed: {0}; PowerShell {1}" -f $passed, $PSVersionTable.PSVersion)
} finally {
    # Only this test's freshly created temporary tree is ever removed recursively.
    $resolved = [IO.Path]::GetFullPath($root)
    if ([IO.Path]::GetDirectoryName($resolved) -eq $tempBase -and [IO.Path]::GetFileName($resolved) -match '^parking-sync-tests-[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Force -Recurse
    }
}
