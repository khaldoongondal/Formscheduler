[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('preview', 'production')]
    [string]$Environment,

    [Parameter(Mandatory)]
    [uri]$Address,

    [string]$PreviewBranch,
    [string]$VercelCommand,
    [ValidateRange(1, 600)]
    [int]$VerificationTimeoutSeconds = 180
)

$ErrorActionPreference = 'Stop'
if (!$Address.IsAbsoluteUri -or $Address.Scheme -ne 'https' -or !$Address.IsDefaultPort -or $Address.UserInfo -or $Address.Query -or $Address.Fragment -or $Address.AbsolutePath -ne '/') {
    throw 'Use the HTTPS origin registered with Whop, for example https://app.formbook.ca.'
}
if ($PreviewBranch -and $Environment -ne 'preview') { throw 'A branch override applies only to Preview.' }

$team = 'gondal-tech'
$project = 'formscheduler'
$flag = 'FORMBOOK_WHOP_ENABLED'
$webhook = [uri]::new($Address, '/api/webhooks/whop')
$prefix = @()
if ($VercelCommand) {
    $command = (Get-Command $VercelCommand -ErrorAction Stop).Source
} else {
    $command = (Get-Command npx.cmd -ErrorAction Stop).Source
    $prefix = @('--yes', 'vercel@65.14.0')
}

function Invoke-VercelJson([string[]]$Arguments, [switch]$AllowMissingFlag) {
    # CLI 65.14 emits success JSON on stdout and diagnostics or failure JSON on stderr.
    # Keep native stderr records separate so a progress message cannot corrupt JSON.
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $result = & $command @prefix @Arguments --scope $team 2>&1
    $rc = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    $stdout = ($result | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) -join [Environment]::NewLine
    if ($rc -ne 0) {
        if ($AllowMissingFlag) {
            $stderr = ($result | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine
            foreach ($stream in @($stderr, $stdout)) {
                if ($stream -match '(?ms)^\s*(\{.*\})\s*$') {
                    try { $failure = ConvertFrom-Json -InputObject $Matches[1] } catch { continue }
                    if ($failure.status -eq 'error' -and $failure.reason -eq 'env_not_found') { return }
                }
            }
        }
        throw "Vercel $($Arguments[0]) failed (exit $rc). Check the '$team/$project' project before retrying."
    }
    return (ConvertFrom-Json -InputObject $stdout)
}

function Get-DeploymentHost([string]$Url) {
    if (!$Url) { throw 'Vercel did not return a deployment URL.' }
    if ($Url -notmatch '^https://') { $Url = 'https://' + $Url }
    $uri = [uri]$Url
    if ($uri.Scheme -ne 'https' -or !$uri.IsDefaultPort -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or $uri.AbsolutePath -ne '/' -or $uri.HostNameType -ne 'Dns') {
        throw 'Vercel did not return a valid deployment hostname.'
    }
    return $uri.DnsSafeHost
}

function Assert-Deployment($Deployment) {
    if ($Deployment.name -ne $project -or $Deployment.id -cnotmatch '^dpl_[A-Za-z0-9]+$' -or $Deployment.readyState -ne 'READY') {
        throw "Expected a ready deployment of $project."
    }
    if ($Environment -eq 'production' -and $Deployment.target -ne 'production') { throw 'Expected the Production deployment.' }
    if ($Environment -eq 'preview' -and $Deployment.target -notin @($null, '', 'preview')) { throw 'Expected a Preview deployment.' }
}

function Read-AliasDeployment {
    $deployment = Invoke-VercelJson @('inspect', $Address.Host, '--json')
    Assert-Deployment $deployment
    if ($deployment.contextName -ne $team -or (Get-DeploymentHost $deployment.url) -eq $Address.Host -or $Address.Host -notin @($deployment.aliases)) {
        throw "Supply the registered, stable $team/$project alias. An immutable deployment URL keeps its old settings."
    }
    return $deployment
}

$current = Read-AliasDeployment
# --project and --scope select the same project even in an unlinked checkout.
$remove = @('env', 'remove', $flag, '--environment', $Environment, '--project', $project, '--yes', '--json')
if ($PreviewBranch) { $remove += @('--git-branch', $PreviewBranch) }
$removed = Invoke-VercelJson $remove -AllowMissingFlag
if ($null -ne $removed -and ($removed.outcome -ne 'removed' -or $removed.env.key -cne $flag -or $Environment -notin @($removed.env.target) -or ($PreviewBranch -and $removed.env.gitBranch -cne $PreviewBranch))) {
    throw 'Vercel did not confirm removal of the requested environment flag.'
}

# Rebuild the exact deployed source, including when the flag was previously removed.
$created = Invoke-VercelJson @('redeploy', $current.id, '--environment', $Environment, '--json')
if ($created.outcome -ne 'redeployed' -or @($created.warnings | Where-Object { $_.reason -eq 'prebuilt_output_reused' }).Count) {
    throw 'Vercel did not confirm a fresh rebuild with the updated environment.'
}
$expected = $created.deployment
Assert-Deployment $expected
$expectedHost = Get-DeploymentHost $expected.url
if ($expected.id -ceq $current.id -or $expectedHost -eq (Get-DeploymentHost $current.url) -or $expectedHost -eq $Address.Host) {
    throw 'Vercel did not return a distinct new deployment ID and immutable URL.'
}

$deadline = [DateTime]::UtcNow.AddSeconds($VerificationTimeoutSeconds)
do {
    $live = Read-AliasDeployment
    if ($live.id -cne $current.id) {
        if ($live.id -cne $expected.id -or (Get-DeploymentHost $live.url) -ne $expectedHost) {
            throw 'Another deployment reached the canonical alias. Check concurrent deployments before retrying.'
        }
        try {
            $response = Invoke-WebRequest -Uri $webhook -Method Head -MaximumRedirection 0 -TimeoutSec 10 -UseBasicParsing
        } catch {
            $response = $null
        }
        if ($null -ne $response -and $response.StatusCode -eq 200 -and $response.Headers['X-FormBook-Whop-Mode'] -eq 'disabled' -and $response.Headers['X-FormBook-Upgrade-Mode'] -eq 'legacy') {
            $confirmed = Read-AliasDeployment
            if ($confirmed.id -cne $expected.id -or (Get-DeploymentHost $confirmed.url) -ne $expectedHost) {
                throw 'The registered alias changed during the shutdown check.'
            }
            Write-Output "Verified the legacy upgrade path and disabled Whop plan updates at $($Address.Host) on deployment $($expected.id)."
            return
        }
    }
    if ([DateTime]::UtcNow -lt $deadline) { Start-Sleep -Seconds 3 }
} while ([DateTime]::UtcNow -lt $deadline)
throw 'Could not confirm the legacy upgrade path and disabled Whop updates on the new deployment. Check the canonical alias, branch overrides and endpoint before declaring shutdown complete.'
