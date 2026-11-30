#requires -Version 5.1
[CmdletBinding()]
param(
    [switch]$Apply,
    [string]$SourcePath = '',
    [string]$PublicPath = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $SourcePath) { $SourcePath = Split-Path -Parent $PSScriptRoot }
if (-not $PublicPath) { $PublicPath = Join-Path (Split-Path -Parent $SourcePath) 'parking-erp-public' }
$script:GitExecutable = (Get-Command git.exe -CommandType Application -ErrorAction Stop).Source
$script:ExpectedOrigin = 'https://github.com/VolZa/parking-erp'

function Quote-NativeArgument([string]$Value) {
    # Win32 argument quoting, including trailing backslashes. No shell evaluates Git arguments.
    return '"' + ([regex]::Replace(([regex]::Replace($Value, '(\\*)"', '$1$1\"')), '(\\+)$', '$1$1')) + '"'
}

function Invoke-Git([string]$Repository, [string[]]$Arguments) {
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $script:GitExecutable
    $argsList = @('-c', "safe.directory=$Repository", '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-C', $Repository) + $Arguments
    $start.Arguments = ($argsList | ForEach-Object { Quote-NativeArgument $_ }) -join ' '
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.StandardOutputEncoding = New-Object System.Text.UTF8Encoding($false)
    $start.StandardErrorEncoding = New-Object System.Text.UTF8Encoding($false)
    # Do not let inherited Git overrides redirect operations to another repository/index.
    foreach ($name in @($start.EnvironmentVariables.Keys)) {
        if ($name -like 'GIT_*') { $start.EnvironmentVariables.Remove($name) }
    }
    $start.EnvironmentVariables['GIT_OPTIONAL_LOCKS'] = '0'
    $start.EnvironmentVariables['GIT_NO_REPLACE_OBJECTS'] = '1'
    $start.EnvironmentVariables['GIT_NO_LAZY_FETCH'] = '1'
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $start
    try {
        [void]$process.Start()
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) {
            # Git's raw diagnostics could contain a URL, token or historical file contents.
            throw "Не вдалося виконати Git-перевірку '$($Arguments[0])' у '$Repository'."
        }
        [void]$stderr.Result
        return $stdout.Result
    } finally { $process.Dispose() }
}

function Get-CanonicalDirectory([string]$Path) {
    if (-not [IO.Directory]::Exists($Path)) { throw "Каталог не знайдено: $Path" }
    $full = [IO.Path]::GetFullPath($Path).TrimEnd([char[]]'\/')
    $cursor = $full
    while ($cursor) {
        $item = Get-Item -LiteralPath $cursor -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Символічне посилання або junction у шляху: $cursor" }
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
    return $full
}

function Assert-RelativePath([string]$Path) {
    if (-not $Path -or $Path.Contains('\') -or [IO.Path]::IsPathRooted($Path) -or $Path -match '[\x00-\x1f:*?"<>|]') {
        throw 'Небезпечна назва файлу в Git-знімку.'
    }
    foreach ($part in $Path.Split('/')) {
        if (-not $part -or $part -in @('.', '..') -or $part -match '[. ]$' -or $part -ieq '.git' -or
            $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') { throw "Небезпечний шлях: $Path" }
    }
}

function Get-ChildPath([string]$Root, [string]$Relative) {
    Assert-RelativePath $Relative
    $full = [IO.Path]::GetFullPath((Join-Path $Root $Relative.Replace('/', [IO.Path]::DirectorySeparatorChar)))
    if (-not $full.StartsWith($Root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Шлях виходить за межі каталогу.' }
    return $full
}

function Assert-NoReparsePoint([string]$Root, [string]$Relative) {
    $cursor = Get-ChildPath $Root $Relative
    while ($cursor.Length -gt $Root.Length) {
        if (Test-Path -LiteralPath $cursor) {
            $item = Get-Item -LiteralPath $cursor -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Посилання у публічному шляху: $Relative" }
        }
        $cursor = [IO.Path]::GetDirectoryName($cursor)
    }
}

function Test-ForbiddenPath([string]$Path) {
    foreach ($part in $Path.Split('/')) {
        if ($part -match '^(?i:\.git|\.clasp|node_modules|dist|\.cache|coverage|secrets|\.secrets|tmp|temp|logs)$' -or
            $part -match '^(?i:\.clasp.*\.json|\.clasprc.*\.json|\.env.*|\.npmrc|\.netrc|\.pypirc|\.git-credentials|credentials.*\.json|application_default_credentials.*\.json|auth.*\.json|oauth.*\.json|client_secret.*\.json|token.*\.json|service[-_]account.*\.json)$' -or
            $part -match '(?i)\.(?:env|pem|key|p12|pfx|credentials\.json|secret\.json|token\.json|log|tmp|bak)$' -or
            $part -ieq 'Код.js') { return $true }
    }
    return $false
}

function Get-Tree([string]$Repository) {
    $result = @{}
    $output = Invoke-Git $Repository @('ls-tree', '-r', '-z', '--full-tree', 'HEAD')
    foreach ($entry in $output.Split([char]0)) {
        if (-not $entry) { continue }
        if ($entry -notmatch '^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$') { throw 'Підмодулі та символічні посилання не підтримуються.' }
        $blob = $Matches[2]
        $relative = $Matches[3]
        Assert-RelativePath $relative
        if ($result.ContainsKey($relative)) { throw "Колізія назв файлів Windows: $relative" }
        $result[$relative] = $blob
    }
    return $result
}

function Assert-Repository([string]$Repository, [bool]$Public) {
    $gitDir = Join-Path $Repository '.git'
    if (-not [IO.Directory]::Exists($gitDir)) { throw "Потрібен окремий Git-репозиторій із каталогом .git: $Repository" }
    # Metadata is inspected separately; snapshot paths may never address .git.
    $metadata = Get-Item -LiteralPath $gitDir -Force
    if ($metadata.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Каталог .git не може бути посиланням.' }
    $top = (Invoke-Git $Repository @('rev-parse', '--show-toplevel')).Trim().Replace('/', '\').TrimEnd('\')
    $common = (Invoke-Git $Repository @('rev-parse', '--path-format=absolute', '--git-common-dir')).Trim().Replace('/', '\').TrimEnd('\')
    if ($top -ine $Repository -or $common -ine $gitDir) { throw "Каталог належить іншому репозиторію або worktree: $Repository" }
    if ((Invoke-Git $Repository @('symbolic-ref', '--quiet', '--short', 'HEAD')).Trim() -cne 'main') { throw "Потрібна гілка main: $Repository" }
    if ((Invoke-Git $Repository @('rev-parse', '--is-shallow-repository')).Trim() -ne 'false') { throw 'Shallow-репозиторій не дозволяє перевірити всю історію.' }
    $config = Invoke-Git $Repository @('config', '--local', '--list')
    if ($config -match '(?im)^(?:extensions\.partialclone=|remote\..*\.promisor=true$)') { throw 'Partial clone не підтримується для перевірки без мережевих запитів.' }
    foreach ($entry in (Invoke-Git $Repository @('ls-files', '-v', '-z')).Split([char]0)) {
        if ($entry -cmatch '^[a-zS] ') { throw 'Skip-worktree або assume-unchanged можуть приховувати незбережені зміни.' }
    }
    if ((Invoke-Git $Repository @('for-each-ref', '--format=%(refname)', 'refs/replace')).Trim() -or [IO.File]::Exists((Join-Path $gitDir 'info/grafts'))) {
        throw 'Replace refs або grafts заважають перевірці історії.'
    }
    if ((Invoke-Git $Repository @('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none')).Length -ne 0) {
        throw "Є незбережені зміни або невідстежувані файли: $Repository"
    }
    if ($Public) {
        foreach ($arguments in @(@('remote', 'get-url', '--all', 'origin'), @('remote', 'get-url', '--push', '--all', 'origin'))) {
            $url = (Invoke-Git $Repository $arguments).Trim()
            if ($url -notmatch '^(?:https://github\.com/VolZa/parking-erp(?:\.git)?|git@github\.com:VolZa/parking-erp\.git|ssh://git@github\.com/VolZa/parking-erp\.git)$') {
                throw 'Origin публічного репозиторію не відповідає очікуваному GitHub. Значення приховано.'
            }
        }
    }
    return (Invoke-Git $Repository @('rev-parse', 'HEAD')).Trim()
}

function Assert-SeparateHistory([string]$Source, [string]$Public) {
    $sourceCommits = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($id in (Invoke-Git $Source @('rev-list', '--all')).Split([char]10)) { if ($id.Trim()) { [void]$sourceCommits.Add($id.Trim()) } }
    foreach ($id in (Invoke-Git $Public @('rev-list', '--all')).Split([char]10)) {
        if ($sourceCommits.Contains($id.Trim())) { throw 'Публічна історія містить коміти основного репозиторію. Синхронізацію зупинено.' }
    }
}

function Get-HistoricalSpreadsheetIds([string]$Source) {
    $ids = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($id in (Invoke-Git $Source @('log', '--all', '--diff-filter=AM', '--format=%H', '--', 'src/server/config.ts')).Split([char]10)) {
        if (-not $id.Trim()) { continue }
        $version = Invoke-Git $Source @('show', ($id.Trim() + ':src/server/config.ts'))
        foreach ($match in [regex]::Matches($version, '\bSPREADSHEET_ID\s*=\s*["''](?<id>[A-Za-z0-9_-]{20,})["'']')) { [void]$ids.Add($match.Groups['id'].Value) }
    }
    return ,$ids
}

function Export-Snapshot([string]$Source, [string]$ZipPath, [string]$ExportPath) {
    [void](Invoke-Git $Source @('archive', '--format=zip', "--output=$ZipPath", 'HEAD'))
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        $seen = @{}
        foreach ($entry in $archive.Entries) {
            if ($entry.FullName.EndsWith('/')) { Assert-RelativePath $entry.FullName.TrimEnd('/'); continue }
            Assert-RelativePath $entry.FullName
            if ($seen.ContainsKey($entry.FullName)) { throw "Колізія назв в архіві: $($entry.FullName)" }
            $seen[$entry.FullName] = $true
            [void](Get-ChildPath $ExportPath $entry.FullName)
        }
    } finally { $archive.Dispose() }
    [IO.Compression.ZipFile]::ExtractToDirectory($ZipPath, $ExportPath)
}

function Get-ExportFiles([string]$ExportPath, $OldIds) {
    $files = @{}
    $patterns = @(
        '(?:AIza[0-9A-Za-z_-]{30,}|ya29\.[A-Za-z0-9_-]+|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})',
        '(?:AKIA|ASIA)[A-Z0-9]{16}',
        '["''](?!YOUR_|TEST_|test-|private-test-)[A-Za-z0-9_-]{40,}["'']',
        '-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
        '(?i)https?://[^\s/:]+:[^\s/]+@',
        '(?i)https?://(?:docs\.google\.com/(?:spreadsheets|document)/d|script\.google\.com/(?:macros/s|home/projects)|drive\.google\.com/file/d)/[A-Za-z0-9_-]{15,}',
        '(?i)\b(?:password|passwd|access_token|refresh_token|client_secret|api_key|spreadsheet_?id|script_?id)["'']?\s*[:=]\s*["''](?!YOUR_[A-Z_]+["'']|<)[^"''\r\n]{12,}["'']'
    )
    foreach ($file in Get-ChildItem -LiteralPath $ExportPath -Recurse -File -Force) {
        $relative = $file.FullName.Substring($ExportPath.Length + 1).Replace('\', '/')
        if (Test-ForbiddenPath $relative) { throw "Небажаний файл у знімку: $relative" }
        $bytes = [IO.File]::ReadAllBytes($file.FullName)
        try {
            if ($bytes.Length -ge 2 -and $bytes[0] -eq 255 -and $bytes[1] -eq 254) { $text = [Text.Encoding]::Unicode.GetString($bytes) }
            elseif ($bytes.Length -ge 2 -and $bytes[0] -eq 254 -and $bytes[1] -eq 255) { $text = [Text.Encoding]::BigEndianUnicode.GetString($bytes) }
            else { $text = (New-Object Text.UTF8Encoding($false, $true)).GetString($bytes) }
            if ($text.IndexOf([char]0) -ge 0) { throw 'Binary content' }
        } catch { throw "Бінарний або нечитабельний файл потребує ручної перевірки: $relative" }
        foreach ($oldId in $OldIds) { if ($text.Contains($oldId)) { throw "Відомий старий приватний ID у файлі: $relative" } }
        foreach ($pattern in $patterns) { if ([regex]::IsMatch($text, $pattern)) { throw "Потенційно конфіденційні дані у файлі: $relative" } }
        $files[$relative] = $file.FullName
    }
    return $files
}

function Get-SyncPlan([string]$Public, [hashtable]$ExportFiles, [hashtable]$Tracked) {
    $add = New-Object 'System.Collections.Generic.List[string]'
    $update = New-Object 'System.Collections.Generic.List[string]'
    $delete = New-Object 'System.Collections.Generic.List[string]'
    foreach ($relative in @($ExportFiles.Keys | Sort-Object)) {
        $destination = Get-ChildPath $Public $relative
        Assert-NoReparsePoint $Public $relative
        if ([IO.Directory]::Exists($destination)) { throw "Заміна каталогу файлом потребує ручної перевірки: $relative" }
        $parent = [IO.Path]::GetDirectoryName($destination)
        while ($parent.Length -gt $Public.Length) {
            if ([IO.File]::Exists($parent)) { throw "Файл перекриває потрібний каталог: $relative" }
            $parent = [IO.Path]::GetDirectoryName($parent)
        }
        if (-not $Tracked.ContainsKey($relative)) {
            if ([IO.File]::Exists($destination)) { throw "Невідстежуваний локальний файл перекриває знімок: $relative" }
            $add.Add($relative)
        } else {
            $actualName = @($Tracked.Keys | Where-Object { $_ -ieq $relative })[0]
            if ($actualName -cne $relative) { throw "Різний регістр назви потребує ручного узгодження: $relative" }
            if ((Invoke-Git $Public @('hash-object', '--no-filters', $ExportFiles[$relative])).Trim() -ne $Tracked[$relative]) { $update.Add($relative) }
        }
    }
    foreach ($relative in @($Tracked.Keys | Sort-Object)) {
        if (Test-ForbiddenPath $relative) { throw "Публічний Git уже відстежує небажаний файл: $relative" }
        Assert-NoReparsePoint $Public $relative
        if (-not $ExportFiles.ContainsKey($relative)) { $delete.Add($relative) }
    }
    return @{ Add = $add.ToArray(); Update = $update.ToArray(); Delete = $delete.ToArray() }
}

function Apply-SyncPlan([string]$Public, [hashtable]$ExportFiles, [hashtable]$Plan) {
    # Only explicitly planned files are touched. No directory mirroring or recursive deletion.
    foreach ($relative in $Plan.Delete) {
        Assert-NoReparsePoint $Public $relative
        [IO.File]::Delete((Get-ChildPath $Public $relative))
    }
    foreach ($relative in @($Plan.Add) + @($Plan.Update)) {
        Assert-NoReparsePoint $Public $relative
        $destination = Get-ChildPath $Public $relative
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
        [IO.File]::Copy($ExportFiles[$relative], $destination, $true)
    }
}

$temporaryRoot = $null
try {
    $source = Get-CanonicalDirectory $SourcePath
    $public = Get-CanonicalDirectory $PublicPath
    if ($source -ieq $public -or $source.StartsWith($public + '\', [StringComparison]::OrdinalIgnoreCase) -or
        $public.StartsWith($source + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Каталоги мають бути різними й не вкладеними один в один.' }
    $sourceHead = Assert-Repository $source $false
    $publicHead = Assert-Repository $public $true
    Assert-SeparateHistory $source $public
    $sourceTree = Get-Tree $source
    $tracked = Get-Tree $public
    $oldIds = Get-HistoricalSpreadsheetIds $source
    $tempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
    $temporaryRoot = Join-Path $tempBase ('parking-public-sync-' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($temporaryRoot)
    $export = Join-Path $temporaryRoot 'snapshot'
    Export-Snapshot $source (Join-Path $temporaryRoot 'snapshot.zip') $export
    $files = Get-ExportFiles $export $oldIds
    $plan = Get-SyncPlan $public $files $tracked
    # Recheck after export/scanning: a branch, index or HEAD may have changed meanwhile.
    if ((Assert-Repository $source $false) -ne $sourceHead -or (Assert-Repository $public $true) -ne $publicHead) {
        throw 'HEAD змінився під час перевірки. Запустіть скрипт заново.'
    }
    Write-Host ('Режим: ' + $(if ($Apply) { 'Apply' } else { 'Preview' }))
    foreach ($kind in @('Add', 'Update', 'Delete')) { foreach ($relative in $plan[$kind]) { Write-Host ("{0}: {1}" -f $kind, $relative) } }
    if ($Apply) { Apply-SyncPlan $public $files $plan }
    Write-Host ("Додати: {0}; змінити: {1}; видалити: {2}." -f $plan.Add.Count, $plan.Update.Count, $plan.Delete.Count)
    if (-not $Apply) { Write-Host 'Preview завершено. Файли публічного репозиторію не змінено.' }
    else { Write-Host 'Apply завершено. Перевірте різницю перед ручним комітом.' }
    Write-Host 'Після Apply та перевірки змін команди виконуються вручну:'
    Write-Host ("Set-Location -LiteralPath '{0}'" -f $public.Replace("'", "''"))
    Write-Host 'git status --short'
    Write-Host 'git diff --check'
    Write-Host 'git diff --stat'
    Write-Host 'git diff'
    Write-Host 'git add --all'
    Write-Host 'git commit -m "Sync reviewed Parking ERP snapshot"'
    Write-Host 'git push origin main'
} catch {
    Write-Error ("Синхронізацію зупинено: {0}" -f $_.Exception.Message) -ErrorAction Continue
    exit 1
} finally {
    if ($temporaryRoot -and [IO.Directory]::Exists($temporaryRoot)) {
        $resolved = [IO.Path]::GetFullPath($temporaryRoot)
        if ([IO.Path]::GetDirectoryName($resolved) -eq $tempBase -and [IO.Path]::GetFileName($resolved) -match '^parking-public-sync-[a-f0-9]{32}$') {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
