# =============================================================================
# Test de bout en bout J5 (Administration IAM, Audit, Chiffrement PII & Charge k6)
#
# Partie A - Gouvernance IAM, Audit & Chiffrement AES-256-GCM (F18, F19, F20) :
#   A.1 Provisionnement autonome via API Admin Keycloak :
#       - admin_autotest (role ADMIN, sans toucher a admin1)
#       - candidat_orga  (role CLIENT initialement, sans TOTP)
#   A.2 Connexion de client1 + GET /api/me (synchronisation Utilisateur chiffree + audit CONNEXION)
#   A.3 Controles RBAC & Fonctionnalites Admin :
#       - client1 sur GET /api/audit -> HTTP 403 Forbidden
#       - client1 sur GET /api/admin/utilisateurs -> HTTP 403 Forbidden
#       - admin_autotest : GET /api/admin/utilisateurs -> HTTP 200 (retrouve candidat_orga)
#       - admin_autotest : PUT /api/admin/utilisateurs/{id}/roles (CLIENT + ORGANISATEUR)
#         -> HTTP 200 + mfaEnAttenteConfiguration = true (F18 : CONFIGURE_TOTP auto)
#       - admin_autotest : POST /api/admin/utilisateurs/{id}/revoquer-sessions -> HTTP 204 (F19)
#       - admin_autotest : GET /api/audit -> HTTP 200 (CONNEXION, CHANGEMENT_ROLE,
#         REVOCATION_SESSION avec chiffreEnBase=true et detailsDechiffres lisible) (F20)
#   A.4 Preuve cryptographique directe dans PostgreSQL :
#       - utilisateur.email_chiffre commence par 'v1:' et ne contient jamais l'e-mail en clair
#       - journal_audit.details_chiffres commence par 'v1:' et ne contient aucune PII en clair
#
# Partie B - Test de charge officiel Grafana k6 (Section 4 & Section 9) :
#   B.1 Provisionnement parallele rapide (RunspacePool 16 threads) de loaduser1..loaduser200
#   B.2 Creation & publication par orga_autotest d'un evenement dedie de 10 places exactement
#   B.3 Recuperation des 10 placeIds cibles (20 acheteurs simultanes par place = 200 VUs)
#   B.4 Tir Grafana k6 sur le reseau Docker billetterie-iam_backend via https://nginx (TLS)
#   B.5 Preuve mathematique croisee (k6-summary.json + API REST + SQL PostgreSQL) :
#       200 requetes simultanees -> 10 HTTP 201 + 190 HTTP 409 + 0 erreur 5xx/429,
#       ZERO survente (0 doublon place_id), latence p(95) < 500 ms.
# =============================================================================
$ErrorActionPreference = 'Stop'

$BaseUrl           = if ($env:PUBLIC_URL) { $env:PUBLIC_URL.TrimEnd('/') } else { 'https://localhost' }
$KcAdminUser       = if ($env:KC_ADMIN_USER) { $env:KC_ADMIN_USER } else { 'admin' }
$KcAdminPassword   = if ($env:KC_ADMIN_PASSWORD) { $env:KC_ADMIN_PASSWORD } else { 'admin_secret' }
$DockerNetwork     = if ($env:DOCKER_NETWORK) { $env:DOCKER_NETWORK } else { 'billetterie-iam_backend' }
$PostgresContainer = if ($env:PG_CONTAINER) { $env:PG_CONTAINER } else { 'billetterie-iam-postgres-1' }
$PgUser            = if ($env:POSTGRES_USER) { $env:POSTGRES_USER } else { 'postgres' }
$PgDb              = if ($env:POSTGRES_DB) { $env:POSTGRES_DB } else { 'billetterie' }

$DockerExe = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
if (-not (Test-Path -LiteralPath $DockerExe)) {
    $dockerCmd = Get-Command 'docker.exe' -ErrorAction SilentlyContinue
    if ($dockerCmd) {
        $DockerExe = $dockerCmd.Source
    } else {
        $DockerExe = 'docker'
    }
}

$AdminTestUser     = 'admin_autotest'
$AdminTestPassword = 'AdminTest@2026'

$CandidatUser      = 'candidat_orga'
$CandidatPassword  = 'Candidat@2026'

$OrgaTestUser      = 'orga_autotest'
$OrgaTestPassword  = 'OrgaTest@2026'

$LoadUserPrefix    = 'loaduser'
$LoadUserPassword  = 'Password@2026'
$NbLoadUsers       = 200
$NbTargetPlaces    = 10

# -----------------------------------------------------------------------------
# Fonctions utilitaires compatibles Windows PowerShell 5.1
# -----------------------------------------------------------------------------
function Invoke-Curl {
    param(
        [Parameter(Mandatory = $true)][string]$Method,
        [Parameter(Mandatory = $true)][string]$Url,
        [string[]]$Headers = @(),
        [byte[]]$BodyBytes = $null,
        [string]$FormBody = $null
    )
    $argList = New-Object System.Collections.Generic.List[string]
    $argList.Add('-ks')
    $argList.Add('-w')
    $argList.Add('"\n%{http_code}"')
    $argList.Add('-X')
    $argList.Add($Method)
    foreach ($h in $Headers) {
        $argList.Add('-H')
        $argList.Add('"' + ($h -replace '"', '\"') + '"')
    }
    if ($null -ne $BodyBytes) {
        $argList.Add('--data-binary')
        $argList.Add('"@-"')
    } elseif (-not [string]::IsNullOrEmpty($FormBody)) {
        $argList.Add('-d')
        $argList.Add('"' + ($FormBody -replace '"', '\"') + '"')
    }
    $argList.Add('"' + $Url + '"')

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'curl.exe'
    $psi.Arguments = ($argList -join ' ')
    $psi.RedirectStandardOutput = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    if ($null -ne $BodyBytes) {
        $psi.RedirectStandardInput = $true
    }

    $proc = [System.Diagnostics.Process]::Start($psi)
    if ($null -ne $BodyBytes) {
        $proc.StandardInput.BaseStream.Write($BodyBytes, 0, $BodyBytes.Length)
        $proc.StandardInput.BaseStream.Flush()
        $proc.StandardInput.Close()
    }
    $rawOut = $proc.StandardOutput.ReadToEnd()
    $proc.WaitForExit()

    $idx = $rawOut.LastIndexOf("`n")
    if ($idx -lt 0) {
        throw "Reponse curl invalide sur $Method $Url : $rawOut"
    }
    $statusStr = $rawOut.Substring($idx + 1).Trim()
    $bodyStr   = $rawOut.Substring(0, $idx).TrimEnd("`r")
    return [PSCustomObject]@{
        Status = [int]$statusStr
        Body   = $bodyStr
    }
}

function ConvertFrom-JsonList {
    param([string]$Json)
    $list = @()
    if ([string]::IsNullOrWhiteSpace($Json)) { return ,$list }
    $parsed = ConvertFrom-Json -InputObject $Json
    foreach ($item in $parsed) {
        if ($null -ne $item) { $list += $item }
    }
    return ,$list
}

function ConvertFrom-ApiList {
    param([string]$Json)
    $list = @()
    if ([string]::IsNullOrWhiteSpace($Json)) { return ,$list }
    $parsed = ConvertFrom-Json -InputObject $Json
    if ($null -eq $parsed) { return ,$list }

    if ($parsed -is [System.Array]) {
        foreach ($item in $parsed) {
            if ($null -ne $item) { $list += $item }
        }
        return ,$list
    }
    if ($parsed.PSObject.Properties['content'] -and $null -ne $parsed.content) {
        foreach ($item in $parsed.content) {
            if ($null -ne $item) { $list += $item }
        }
        return ,$list
    }
    if ($parsed.PSObject.Properties['items'] -and $null -ne $parsed.items) {
        foreach ($item in $parsed.items) {
            if ($null -ne $item) { $list += $item }
        }
        return ,$list
    }
    $list += $parsed
    return ,$list
}

function Get-OidcToken {
    param(
        [Parameter(Mandatory = $true)][string]$Realm,
        [Parameter(Mandatory = $true)][string]$ClientId,
        [Parameter(Mandatory = $true)][string]$Username,
        [Parameter(Mandatory = $true)][string]$Password
    )
    $form = 'grant_type=password' +
            '&client_id=' + [System.Uri]::EscapeDataString($ClientId) +
            '&username=' + [System.Uri]::EscapeDataString($Username) +
            '&password=' + [System.Uri]::EscapeDataString($Password)

    $resp = Invoke-Curl -Method 'POST' `
        -Url "$BaseUrl/auth/realms/$Realm/protocol/openid-connect/token" `
        -Headers @('Content-Type: application/x-www-form-urlencoded') `
        -FormBody $form

    if ($resp.Status -ne 200) {
        throw "Echec d'authentification OIDC pour '$Username' sur realm '$Realm' (HTTP $($resp.Status)) : $($resp.Body)"
    }
    $tokObj = $resp.Body | ConvertFrom-Json
    if (-not $tokObj.access_token) {
        throw "access_token absent pour '$Username' : $($resp.Body)"
    }
    return [string]$tokObj.access_token
}

function Invoke-PsqlQuery {
    param([Parameter(Mandatory = $true)][string]$Sql)
    $raw = & $DockerExe exec $PostgresContainer psql -U $PgUser -d $PgDb -t -A -c $Sql 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Echec psql dans '$PostgresContainer' (code $LASTEXITCODE) sur [$Sql] : $($raw -join "`n")"
    }
    $lines = @()
    foreach ($line in $raw) {
        $s = ([string]$line).Trim()
        if (-not [string]::IsNullOrWhiteSpace($s)) {
            $lines += $s
        }
    }
    return ,$lines
}

function Ensure-KeycloakUser {
    param(
        [Parameter(Mandatory = $true)][string]$AdminToken,
        [Parameter(Mandatory = $true)][string]$Username,
        [Parameter(Mandatory = $true)][string]$Email,
        [Parameter(Mandatory = $true)][string]$FirstName,
        [Parameter(Mandatory = $true)][string]$LastName,
        [Parameter(Mandatory = $true)][string]$Password,
        [string[]]$AddRealmRoles = @(),
        [string[]]$RemoveRealmRoles = @()
    )
    $adminHeaders = @("Authorization: Bearer $AdminToken")
    $searchUrl = "$BaseUrl/auth/admin/realms/billetterie/users?username=" + [System.Uri]::EscapeDataString($Username) + "&exact=true"
    $searchResp = Invoke-Curl -Method 'GET' -Url $searchUrl -Headers $adminHeaders
    if ($searchResp.Status -ne 200) {
        throw "Impossible de rechercher '$Username' dans Keycloak (HTTP $($searchResp.Status)) : $($searchResp.Body)"
    }
    $found = ConvertFrom-JsonList -Json $searchResp.Body

    if ($found.Count -eq 0) {
        $createObj = @{
            username        = $Username
            email           = $Email
            firstName       = $FirstName
            lastName        = $LastName
            enabled         = $true
            emailVerified   = $true
            requiredActions = @()
            credentials     = @(
                @{
                    type      = 'password'
                    value     = $Password
                    temporary = $false
                }
            )
        }
        $createBytes = [System.Text.Encoding]::UTF8.GetBytes(($createObj | ConvertTo-Json -Depth 5 -Compress))
        $createResp = Invoke-Curl -Method 'POST' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $createBytes
        if ($createResp.Status -ne 201 -and $createResp.Status -ne 204) {
            throw "Echec creation '$Username' dans Keycloak (HTTP $($createResp.Status)) : $($createResp.Body)"
        }
        $afterResp = Invoke-Curl -Method 'GET' -Url $searchUrl -Headers $adminHeaders
        $found = ConvertFrom-JsonList -Json $afterResp.Body
        if ($found.Count -eq 0) {
            throw "Utilisateur '$Username' introuvable apres creation dans Keycloak."
        }
    } else {
        $existingId = [string]$found[0].id
        $updObj = @{
            id              = $existingId
            username        = $Username
            email           = $Email
            firstName       = $FirstName
            lastName        = $LastName
            enabled         = $true
            emailVerified   = $true
            requiredActions = @()
        }
        $updBytes = [System.Text.Encoding]::UTF8.GetBytes(($updObj | ConvertTo-Json -Depth 5 -Compress))
        $updResp = Invoke-Curl -Method 'PUT' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users/$existingId" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $updBytes
        if ($updResp.Status -ne 204 -and $updResp.Status -ne 200) {
            throw "Echec mise a jour '$Username' dans Keycloak (HTTP $($updResp.Status)) : $($updResp.Body)"
        }

        $pwdBytes = [System.Text.Encoding]::UTF8.GetBytes((@{
            type      = 'password'
            value     = $Password
            temporary = $false
        } | ConvertTo-Json -Compress))
        $pwdResp = Invoke-Curl -Method 'PUT' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users/$existingId/reset-password" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $pwdBytes
        if ($pwdResp.Status -ne 204 -and $pwdResp.Status -ne 200) {
            throw "Echec reset-password '$Username' dans Keycloak (HTTP $($pwdResp.Status)) : $($pwdResp.Body)"
        }
    }

    $userId = [string]$found[0].id

    if ($RemoveRealmRoles.Count -gt 0) {
        $rolesToDeleteJson = @()
        foreach ($rName in $RemoveRealmRoles) {
            $rResp = Invoke-Curl -Method 'GET' `
                -Url "$BaseUrl/auth/admin/realms/billetterie/roles/$rName" `
                -Headers $adminHeaders
            if ($rResp.Status -eq 200) {
                $rolesToDeleteJson += $rResp.Body
            }
        }
        if ($rolesToDeleteJson.Count -gt 0) {
            $delPayload = '[' + ($rolesToDeleteJson -join ',') + ']'
            $delBytes = [System.Text.Encoding]::UTF8.GetBytes($delPayload)
            $delResp = Invoke-Curl -Method 'DELETE' `
                -Url "$BaseUrl/auth/admin/realms/billetterie/users/$userId/role-mappings/realm" `
                -Headers ($adminHeaders + @('Content-Type: application/json')) `
                -BodyBytes $delBytes
            if ($delResp.Status -ne 204 -and $delResp.Status -ne 200) {
                throw "Echec retrait des roles ($($RemoveRealmRoles -join ',')) sur '$Username' (HTTP $($delResp.Status)) : $($delResp.Body)"
            }
        }
    }

    if ($AddRealmRoles.Count -gt 0) {
        $rolesToAddJson = @()
        foreach ($rName in $AddRealmRoles) {
            $rResp = Invoke-Curl -Method 'GET' `
                -Url "$BaseUrl/auth/admin/realms/billetterie/roles/$rName" `
                -Headers $adminHeaders
            if ($rResp.Status -ne 200) {
                throw "Role Keycloak '$rName' introuvable (HTTP $($rResp.Status)) : $($rResp.Body)"
            }
            $rolesToAddJson += $rResp.Body
        }
        $addPayload = '[' + ($rolesToAddJson -join ',') + ']'
        $addBytes = [System.Text.Encoding]::UTF8.GetBytes($addPayload)
        $addResp = Invoke-Curl -Method 'POST' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users/$userId/role-mappings/realm" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $addBytes
        if ($addResp.Status -ne 204 -and $addResp.Status -ne 200) {
            throw "Echec attribution des roles ($($AddRealmRoles -join ',')) a '$Username' (HTTP $($addResp.Status)) : $($addResp.Body)"
        }
    }

    return $userId
}

# =============================================================================
# PARTIE A - Gouvernance Admin (F18, F19), Audit (F20) & Chiffrement AES-256-GCM
# =============================================================================
Write-Host "====================================================================="
Write-Host " PARTIE A - Gouvernance IAM (F18, F19), Audit (F20) & AES-256-GCM"
Write-Host "====================================================================="

Write-Host "A.1 Authentification Admin Keycloak (admin-cli) et provisionnement des comptes de test..."
$KcAdminToken = Get-OidcToken -Realm 'master' -ClientId 'admin-cli' -Username $KcAdminUser -Password $KcAdminPassword

$AdminTestId = Ensure-KeycloakUser `
    -AdminToken $KcAdminToken `
    -Username $AdminTestUser `
    -Email 'admin_autotest@billetterie.sn' `
    -FirstName 'Admin' `
    -LastName 'AutoTest' `
    -Password $AdminTestPassword `
    -AddRealmRoles @('ADMIN')

$CandidatKcId = Ensure-KeycloakUser `
    -AdminToken $KcAdminToken `
    -Username $CandidatUser `
    -Email 'candidat_orga@billetterie.sn' `
    -FirstName 'Candidat' `
    -LastName 'Organisateur' `
    -Password $CandidatPassword `
    -AddRealmRoles @('CLIENT') `
    -RemoveRealmRoles @('ORGANISATEUR', 'ADMIN', 'CONTROLEUR')

Write-Host "   -> Compte '$AdminTestUser' (id=$AdminTestId, role=ADMIN) pret (admin1 intact)."
Write-Host "   -> Compte '$CandidatUser' (id=$CandidatKcId, role=CLIENT uniquement, sans TOTP) reinitialise."

Write-Host "A.2 Connexion OIDC de client1, $CandidatUser et $AdminTestUser + synchronisation /api/me..."
$TokenClient1  = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username 'client1'      -Password 'Client@2026'
$TokenCandidat = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username $CandidatUser  -Password $CandidatPassword
$TokenAdmin    = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username $AdminTestUser -Password $AdminTestPassword

$HeadersClient1  = @("Authorization: Bearer $TokenClient1")
$HeadersCandidat = @("Authorization: Bearer $TokenCandidat")
$HeadersAdmin    = @("Authorization: Bearer $TokenAdmin")

$meClient1Resp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/me" -Headers $HeadersClient1
if ($meClient1Resp.Status -ne 200) {
    throw "Echec GET /api/me pour client1 (HTTP $($meClient1Resp.Status)) : $($meClient1Resp.Body)"
}
$meClient1 = $meClient1Resp.Body | ConvertFrom-Json
Write-Host "   -> client1 authentifie via /api/me : username=$($meClient1.username), roles=[$($meClient1.roles -join ', ')]"

# Ouvre aussi une session active et synchronise candidat_orga avant sa promotion et sa revocation
$meCandidatResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/me" -Headers $HeadersCandidat
if ($meCandidatResp.Status -ne 200) {
    throw "Echec GET /api/me pour $CandidatUser (HTTP $($meCandidatResp.Status)) : $($meCandidatResp.Body)"
}

$meAdminResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/me" -Headers $HeadersAdmin
if ($meAdminResp.Status -ne 200) {
    throw "Echec GET /api/me pour $AdminTestUser (HTTP $($meAdminResp.Status)) : $($meAdminResp.Body)"
}

Write-Host "A.3 [RBAC] Verification que client1 est bloque en HTTP 403 sur /api/audit et /api/admin/utilisateurs..."
$rbacAuditResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/audit" -Headers $HeadersClient1
if ($rbacAuditResp.Status -ne 403) {
    throw "ECHEC RBAC : client1 sur GET /api/audit devait recevoir HTTP 403, recu HTTP $($rbacAuditResp.Status) : $($rbacAuditResp.Body)"
}
Write-Host "   -> client1 sur GET /api/audit              -> HTTP 403 Forbidden [OK]"

$rbacAdminUsersResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/admin/utilisateurs" -Headers $HeadersClient1
if ($rbacAdminUsersResp.Status -ne 403) {
    throw "ECHEC RBAC : client1 sur GET /api/admin/utilisateurs devait recevoir HTTP 403, recu HTTP $($rbacAdminUsersResp.Status) : $($rbacAdminUsersResp.Body)"
}
Write-Host "   -> client1 sur GET /api/admin/utilisateurs -> HTTP 403 Forbidden [OK]"

Write-Host "A.4 [Admin IAM] Lecture de GET /api/admin/utilisateurs par $AdminTestUser..."
$usersResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/admin/utilisateurs" -Headers $HeadersAdmin
if ($usersResp.Status -ne 200) {
    throw "Echec GET /api/admin/utilisateurs (attendu HTTP 200, recu $($usersResp.Status)) : $($usersResp.Body)"
}
$adminUsers = ConvertFrom-ApiList -Json $usersResp.Body
$candidatDto = $adminUsers | Where-Object { $_.username -eq $CandidatUser } | Select-Object -First 1
if (-not $candidatDto) {
    throw "Utilisateur '$CandidatUser' introuvable dans GET /api/admin/utilisateurs ($($adminUsers.Count) comptes retournes)."
}
$CandidatApiId = if ($candidatDto.PSObject.Properties['id'] -and $candidatDto.id) { [string]$candidatDto.id } else { $CandidatKcId }
Write-Host "   -> '$CandidatUser' trouve dans /api/admin/utilisateurs (id=$CandidatApiId, roles initiaux=[$($candidatDto.roles -join ', ')])."

Write-Host "A.5 [F18 - MFA TOTP obligatoire] Attribution du role ORGANISATEUR a '$CandidatUser' via PUT /api/admin/utilisateurs/$CandidatApiId/roles..."
$putRolesBytes = [System.Text.Encoding]::UTF8.GetBytes('{"roles":["CLIENT","ORGANISATEUR"]}')
$putRolesResp = Invoke-Curl -Method 'PUT' `
    -Url "$BaseUrl/api/admin/utilisateurs/$CandidatApiId/roles" `
    -Headers ($HeadersAdmin + @('Content-Type: application/json')) `
    -BodyBytes $putRolesBytes
if ($putRolesResp.Status -ne 200) {
    throw "Echec PUT /api/admin/utilisateurs/$CandidatApiId/roles (attendu HTTP 200, recu $($putRolesResp.Status)) : $($putRolesResp.Body)"
}
$candidatPromu = $putRolesResp.Body | ConvertFrom-Json
if ($candidatPromu.mfaEnAttenteConfiguration -ne $true) {
    throw "ECHEC F18 : mfaEnAttenteConfiguration devait etre true apres attribution du role ORGANISATEUR sans TOTP, recu : $($putRolesResp.Body)"
}
$rolesPromus = @($candidatPromu.roles)
if ($rolesPromus -notcontains 'ORGANISATEUR') {
    throw "ECHEC F18 : le role ORGANISATEUR n'apparait pas dans la reponse : $($putRolesResp.Body)"
}

# Verification croisee dans Keycloak que CONFIGURE_TOTP a bien ete positionne
$kcCheckResp = Invoke-Curl -Method 'GET' `
    -Url "$BaseUrl/auth/admin/realms/billetterie/users/$CandidatKcId" `
    -Headers @("Authorization: Bearer $KcAdminToken")
if ($kcCheckResp.Status -eq 200) {
    $kcUserAfter = $kcCheckResp.Body | ConvertFrom-Json
    if (@($kcUserAfter.requiredActions) -notcontains 'CONFIGURE_TOTP') {
        throw "ECHEC F18 : requiredActions de '$CandidatUser' dans Keycloak ne contient pas CONFIGURE_TOTP : $($kcCheckResp.Body)"
    }
}
Write-Host "   -> Promotion ORGANISATEUR reussie (HTTP 200) : mfaEnAttenteConfiguration=$($candidatPromu.mfaEnAttenteConfiguration) (CONFIGURE_TOTP actif dans Keycloak) [OK]"

Write-Host "A.6 [F19 - Revocation de session] Appel POST /api/admin/utilisateurs/$CandidatApiId/revoquer-sessions..."
$revokeResp = Invoke-Curl -Method 'POST' `
    -Url "$BaseUrl/api/admin/utilisateurs/$CandidatApiId/revoquer-sessions" `
    -Headers ($HeadersAdmin + @('Content-Type: application/json')) `
    -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes('{}'))
if ($revokeResp.Status -ne 204) {
    throw "ECHEC F19 : attendu HTTP 204 sur revoquer-sessions, recu HTTP $($revokeResp.Status) : $($revokeResp.Body)"
}
Write-Host "   -> Sessions SSO de '$CandidatUser' revoquees avec succes (HTTP 204 No Content) [OK]"

Write-Host "A.7 [F20 - Journal d'audit] Verification de GET /api/audit (chiffreEnBase=true + detailsDechiffres)..."
$auditResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/audit" -Headers $HeadersAdmin
if ($auditResp.Status -ne 200) {
    throw "Echec GET /api/audit (attendu HTTP 200, recu $($auditResp.Status)) : $($auditResp.Body)"
}
$auditList = ConvertFrom-ApiList -Json $auditResp.Body
if ($auditList.Count -lt 3) {
    throw "Journal d'audit incomplet : attendu au moins 3 entrees, recu $($auditList.Count)."
}

$requiredActionsAudit = @('CONNEXION', 'CHANGEMENT_ROLE', 'REVOCATION_SESSION')
foreach ($act in $requiredActionsAudit) {
    $matching = @($auditList | Where-Object { [string]$_.action -eq $act })
    if ($matching.Count -eq 0) {
        $presentes = ($auditList | ForEach-Object { [string]$_.action } | Select-Object -Unique) -join ', '
        throw "ECHEC F20 : action '$act' absente de GET /api/audit (actions presentes : $presentes)"
    }
    $sample = $matching[0]
    if ($sample.chiffreEnBase -ne $true) {
        throw "ECHEC F20/AES-GCM : chiffreEnBase devait etre true sur l'entree '$act', recu : $($sample | ConvertTo-Json -Compress)"
    }
    if ([string]::IsNullOrWhiteSpace([string]$sample.detailsDechiffres)) {
        throw "ECHEC F20/AES-GCM : detailsDechiffres est vide sur l'entree '$act' : $($sample | ConvertTo-Json -Compress)"
    }
    Write-Host "   -> Audit [$act] present ($($matching.Count) entree(s)) : chiffreEnBase=$($sample.chiffreEnBase), detailsDechiffres='$($sample.detailsDechiffres)'"
}

$actionsConnues = ($auditList | ForEach-Object { [string]$_.action } | Select-Object -Unique) -join ', '
Write-Host "   -> Actions d'audit recensees via GET /api/audit ($($auditList.Count) entrees) : [$actionsConnues]"

Write-Host "A.8 [Preuve cryptographique PostgreSQL] Verification du chiffrement AES-256-GCM au repos (prefixe v1:)..."
$emailChiffreLines = Invoke-PsqlQuery -Sql "SELECT email_chiffre FROM utilisateur WHERE username = 'client1';"
if ($emailChiffreLines.Count -eq 0 -or [string]::IsNullOrWhiteSpace($emailChiffreLines[0])) {
    throw "Aucune valeur email_chiffre trouvee dans la table utilisateur pour username='client1'."
}
$emailChiffreVal = $emailChiffreLines[0]
if (-not $emailChiffreVal.StartsWith('v1:')) {
    throw "ECHEC AES-256-GCM : utilisateur.email_chiffre pour client1 ne commence pas par 'v1:' ($emailChiffreVal)"
}
if ($emailChiffreVal -match 'client1@billetterie\.sn' -or $emailChiffreVal -match '@') {
    throw "FUITE PII CRITIQUE : utilisateur.email_chiffre contient une adresse e-mail en clair ($emailChiffreVal) !"
}
$apercuEmailChiffre = $emailChiffreVal.Substring(0, [Math]::Min(44, $emailChiffreVal.Length)) + '...'
Write-Host "   -> SQL utilisateur.email_chiffre (client1) : '$apercuEmailChiffre' (commence par v1:, 0 texte clair) [OK]"

$auditSqlLines = Invoke-PsqlQuery -Sql "SELECT details_chiffres FROM journal_audit WHERE details_chiffres IS NOT NULL LIMIT 15;"
if ($auditSqlLines.Count -eq 0) {
    throw "Aucune ligne avec details_chiffres non NULL trouvee dans journal_audit."
}
foreach ($cipherRow in $auditSqlLines) {
    if (-not $cipherRow.StartsWith('v1:')) {
        throw "ECHEC AES-256-GCM : journal_audit.details_chiffres ne commence pas par 'v1:' ($cipherRow)"
    }
    if ($cipherRow -match 'client1@billetterie\.sn' -or $cipherRow -match 'candidat_orga@billetterie\.sn') {
        throw "FUITE PII CRITIQUE : journal_audit.details_chiffres contient un e-mail en clair ($cipherRow) !"
    }
}
$apercuAuditChiffre = $auditSqlLines[0].Substring(0, [Math]::Min(44, $auditSqlLines[0].Length)) + '...'
Write-Host "   -> SQL journal_audit.details_chiffres ($($auditSqlLines.Count) lignes verifiees) : '$apercuAuditChiffre' (100% v1:, 0 PII en clair) [OK]"

# =============================================================================
# PARTIE B - Test de charge Grafana k6 : 200 requetes simultanees sur 10 places
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " PARTIE B - Test de charge Grafana k6 (200 VUs simultanes / 10 places)"
Write-Host "====================================================================="

Write-Host "B.1 Verification / creation rapide des $NbLoadUsers acheteurs ($($LoadUserPrefix)1..$($LoadUserPrefix)$NbLoadUsers) dans Keycloak..."
$swProvision = [System.Diagnostics.Stopwatch]::StartNew()
$KcAdminTokenB = Get-OidcToken -Realm 'master' -ClientId 'admin-cli' -Username $KcAdminUser -Password $KcAdminPassword

$existingLoadResp = Invoke-Curl -Method 'GET' `
    -Url "$BaseUrl/auth/admin/realms/billetterie/users?search=$LoadUserPrefix&max=500&briefRepresentation=true" `
    -Headers @("Authorization: Bearer $KcAdminTokenB")
if ($existingLoadResp.Status -ne 200) {
    throw "Echec recherche des comptes '$LoadUserPrefix*' dans Keycloak (HTTP $($existingLoadResp.Status)) : $($existingLoadResp.Body)"
}
$existingLoadUsers = ConvertFrom-JsonList -Json $existingLoadResp.Body
$existingNames = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
foreach ($u in $existingLoadUsers) {
    if ($u.username) {
        [void]$existingNames.Add([string]$u.username)
    }
}

$missingIndices = @()
foreach ($i in 1..$NbLoadUsers) {
    if (-not $existingNames.Contains("$LoadUserPrefix$i")) {
        $missingIndices += $i
    }
}

if ($missingIndices.Count -gt 0) {
    Write-Host "   -> Creation parallele (RunspacePool 16 threads) de $($missingIndices.Count) comptes manquants..."
    $pool = [runspacefactory]::CreateRunspacePool(1, 16)
    $pool.Open()
    $createJobs = @()

    $createLoadUserScript = {
        param($BaseUrl, $AdminToken, $Prefix, $Password, $Index)
        $uname = "$Prefix$Index"
        $payloadObj = @{
            username        = $uname
            email           = "$uname@billetterie.sn"
            firstName       = 'Load'
            lastName        = "User$Index"
            enabled         = $true
            emailVerified   = $true
            requiredActions = @()
            credentials     = @(
                @{
                    type      = 'password'
                    value     = $Password
                    temporary = $false
                }
            )
        }
        $jsonStr = $payloadObj | ConvertTo-Json -Depth 5 -Compress
        $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($jsonStr)

        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = 'curl.exe'
        $psi.Arguments = '-ks -w "\n%{http_code}" -X POST -H "Authorization: Bearer ' + $AdminToken + '" -H "Content-Type: application/json" --data-binary "@-" "' + $BaseUrl + '/auth/admin/realms/billetterie/users"'
        $psi.RedirectStandardInput  = $true
        $psi.RedirectStandardOutput = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow  = $true

        $proc = [System.Diagnostics.Process]::Start($psi)
        $proc.StandardInput.BaseStream.Write($bodyBytes, 0, $bodyBytes.Length)
        $proc.StandardInput.BaseStream.Flush()
        $proc.StandardInput.Close()
        $rawOut = $proc.StandardOutput.ReadToEnd()
        $proc.WaitForExit()

        $idx = $rawOut.LastIndexOf("`n")
        $code = if ($idx -ge 0) { [int]($rawOut.Substring($idx + 1).Trim()) } else { 0 }
        $body = if ($idx -ge 0) { $rawOut.Substring(0, $idx).TrimEnd("`r") } else { $rawOut }
        [PSCustomObject]@{
            Username = $uname
            Status   = $code
            Body     = $body
        }
    }

    foreach ($idx in $missingIndices) {
        $ps = [powershell]::Create().AddScript($createLoadUserScript).
            AddArgument($BaseUrl).
            AddArgument($KcAdminTokenB).
            AddArgument($LoadUserPrefix).
            AddArgument($LoadUserPassword).
            AddArgument($idx)
        $ps.RunspacePool = $pool
        $createJobs += [PSCustomObject]@{ Pipe = $ps; Handle = $ps.BeginInvoke() }
    }

    $creationResults = foreach ($j in $createJobs) {
        $j.Pipe.EndInvoke($j.Handle)
        $j.Pipe.Dispose()
    }
    $pool.Close()
    $pool.Dispose()

    $failedCreations = @($creationResults | Where-Object { $_.Status -ne 201 -and $_.Status -ne 204 -and $_.Status -ne 409 })
    if ($failedCreations.Count -gt 0) {
        $firstFail = $failedCreations[0]
        throw "Echec creation compte de charge '$($firstFail.Username)' (HTTP $($firstFail.Status)) : $($firstFail.Body)"
    }
}
$swProvision.Stop()

# Verification rapide qu'un compte loaduser1 obtient bien un token OIDC valide
$testLoadToken = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username "$($LoadUserPrefix)1" -Password $LoadUserPassword
if ([string]::IsNullOrWhiteSpace($testLoadToken)) {
    throw "Impossible d'obtenir un token OIDC de verification pour $($LoadUserPrefix)1."
}
Write-Host ("   -> {0} comptes '{1}1..{1}{0}' prets en {2:N2} s (crees lors de ce run : {3})." -f $NbLoadUsers, $LoadUserPrefix, $swProvision.Elapsed.TotalSeconds, $missingIndices.Count)

Write-Host "B.2 Creation et publication par '$OrgaTestUser' d'un evenement dedie de $NbTargetPlaces places exactement..."
$KcAdminTokenOrga = Get-OidcToken -Realm 'master' -ClientId 'admin-cli' -Username $KcAdminUser -Password $KcAdminPassword
[void](Ensure-KeycloakUser `
    -AdminToken $KcAdminTokenOrga `
    -Username $OrgaTestUser `
    -Email 'orga_autotest@billetterie.sn' `
    -FirstName 'Orga' `
    -LastName 'AutoTest' `
    -Password $OrgaTestPassword `
    -AddRealmRoles @('ORGANISATEUR'))

$TokenOrga = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username $OrgaTestUser -Password $OrgaTestPassword
$HeadersOrga = @("Authorization: Bearer $TokenOrga")

$RunTag    = [guid]::NewGuid().ToString().Substring(0, 8)
$DateDebut = ([DateTime]::UtcNow.AddDays(45)).ToString('yyyy-MM-ddTHH:mm:ssZ')
$EvtTitre  = "Concert Test Charge k6 - 10 places VIP ($RunTag)"

$evtPayloadObj = @{
    titre       = $EvtTitre
    description = "Tir de charge Grafana k6 : 200 acheteurs simultanes sur 10 places ($RunTag)"
    lieu        = 'Dakar Arena - Diamniadio'
    dateDebut   = $DateDebut
    categories  = @(
        @{
            nom           = 'Carre VIP Choc k6'
            prix          = 25000
            capacite      = $NbTargetPlaces
            placesParRang = 5
        }
    )
}
$evtPayloadBytes = [System.Text.Encoding]::UTF8.GetBytes(($evtPayloadObj | ConvertTo-Json -Depth 5 -Compress))
$creerEvtResp = Invoke-Curl -Method 'POST' `
    -Url "$BaseUrl/api/organisateur/evenements" `
    -Headers ($HeadersOrga + @('Content-Type: application/json')) `
    -BodyBytes $evtPayloadBytes
if ($creerEvtResp.Status -ne 201) {
    throw "Echec creation evenement de charge (attendu HTTP 201, recu $($creerEvtResp.Status)) : $($creerEvtResp.Body)"
}
$evtCree = $creerEvtResp.Body | ConvertFrom-Json
$LoadEventId = [string]$evtCree.id

$pubEvtResp = Invoke-Curl -Method 'POST' `
    -Url "$BaseUrl/api/organisateur/evenements/$LoadEventId/publier" `
    -Headers ($HeadersOrga + @('Content-Type: application/json')) `
    -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes('{}'))
if ($pubEvtResp.Status -ne 200) {
    throw "Echec publication evenement de charge $LoadEventId (HTTP $($pubEvtResp.Status)) : $($pubEvtResp.Body)"
}
Write-Host "   -> Evenement publie : id=$LoadEventId, titre='$EvtTitre', capacite=$($evtCree.capaciteTotale) places."

Write-Host "B.3 Recuperation des $NbTargetPlaces placeIds libres cibles..."
$placesInitResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/evenements/$LoadEventId/places"
if ($placesInitResp.Status -ne 200) {
    throw "Impossible de lire les places de $LoadEventId (HTTP $($placesInitResp.Status)) : $($placesInitResp.Body)"
}
$placesInit = ConvertFrom-JsonList -Json $placesInitResp.Body
$placesLibresInit = @($placesInit | Where-Object { $_.statut -eq 'LIBRE' })
if ($placesInit.Count -ne $NbTargetPlaces -or $placesLibresInit.Count -ne $NbTargetPlaces) {
    throw "Attendu exactement $NbTargetPlaces places LIBRE avant le tir k6, trouve total=$($placesInit.Count), libres=$($placesLibresInit.Count)."
}
$TargetPlaceIds = @($placesLibresInit | ForEach-Object { [string]$_.id })
$TargetPlaceIdsCsv = $TargetPlaceIds -join ','
Write-Host "   -> $($TargetPlaceIds.Count) places LIBRE verrouillees comme cibles ($($NbLoadUsers / $NbTargetPlaces) acheteurs concurrents par place)."

Write-Host "B.4 Lancement du conteneur officiel grafana/k6:latest sur le reseau '$DockerNetwork' (cible https://nginx)..."
$K6Dir = Join-Path $PSScriptRoot 'k6'
$K6SummaryPath = Join-Path $K6Dir 'k6-summary.json'
if (Test-Path -LiteralPath $K6SummaryPath) {
    Remove-Item -LiteralPath $K6SummaryPath -Force
}

& $DockerExe run --rm -i `
    --user root `
    --network $DockerNetwork `
    -v "${K6Dir}:/scripts" `
    -e "BASE_URL=https://nginx" `
    -e "PUBLIC_HOST=localhost" `
    -e "VUS=$NbLoadUsers" `
    -e "LOAD_USER_PREFIX=$LoadUserPrefix" `
    -e "LOAD_USER_PASSWORD=$LoadUserPassword" `
    -e "EVENT_ID=$LoadEventId" `
    -e "TARGET_PLACE_IDS=$TargetPlaceIdsCsv" `
    grafana/k6:latest run /scripts/reservation-load-test.js
$k6ExitCode = $LASTEXITCODE

if (-not (Test-Path -LiteralPath $K6SummaryPath)) {
    throw "Le fichier de synthese k6 '$K6SummaryPath' n'a pas ete genere (code de sortie k6 = $k6ExitCode)."
}
if ($k6ExitCode -ne 0) {
    throw "Grafana k6 a echoue sur au moins un threshold (code de sortie = $k6ExitCode). Consultez '$K6SummaryPath'."
}

Write-Host "B.5 Verification mathematique croisee (k6-summary.json + API REST + SQL PostgreSQL)..."
$k6SummaryRaw = Get-Content -LiteralPath $K6SummaryPath -Raw -Encoding UTF8
$k6Summary    = $k6SummaryRaw | ConvertFrom-Json

$k6Nb201   = [int]$k6Summary.metrics.reservations_acceptees_201.values.count
$k6Nb409   = [int]$k6Summary.metrics.conflits_propres_409.values.count
$k6NbErr   = [int]$k6Summary.metrics.erreurs_inattendues.values.count
$k6GaugeOk = [int]$k6Summary.metrics.places_vendues_exactes.values.value

$latMetricProp = $k6Summary.metrics.PSObject.Properties['http_req_duration{scenario:rush_200_vus}']
if ($null -ne $latMetricProp) {
    $latValues = $latMetricProp.Value.values
} else {
    $latValues = $k6Summary.metrics.duree_reservation_rush.values
}

$p50Prop = $latValues.PSObject.Properties['p(50)']
$p95Prop = $latValues.PSObject.Properties['p(95)']
$p99Prop = $latValues.PSObject.Properties['p(99)']

$latAvg = [double]$latValues.avg
$latP50 = if ($null -ne $p50Prop) { [double]$p50Prop.Value } else { [double]$latValues.med }
$latP95 = [double]$p95Prop.Value
$latP99 = if ($null -ne $p99Prop) { [double]$p99Prop.Value } else { 0.0 }
$latMax = [double]$latValues.max

$ExpectedConflicts = $NbLoadUsers - $NbTargetPlaces

if (($k6Nb201 + $k6Nb409 + $k6NbErr) -ne $NbLoadUsers) {
    throw "Incoherence du nombre total de requetes k6 : 201=$k6Nb201 + 409=$k6Nb409 + err=$k6NbErr != $NbLoadUsers"
}
if ($k6NbErr -ne 0) {
    throw "ECHEC CHARGE : $k6NbErr erreur(s) inattendue(s) (5xx / 429) detectee(s) pendant le tir de 200 VUs !"
}
if ($k6Nb201 -ne $NbTargetPlaces) {
    throw "ECHEC ANTI-SURVENTE (k6) : attendu exactement $NbTargetPlaces reservations HTTP 201, recu $k6Nb201 !"
}
if ($k6Nb409 -ne $ExpectedConflicts) {
    throw "ECHEC ANTI-SURVENTE (k6) : attendu exactement $ExpectedConflicts conflits HTTP 409, recu $k6Nb409 !"
}
if ($k6GaugeOk -ne 1) {
    throw "ECHEC ANTI-SURVENTE (jauge teardown k6) : places_vendues_exactes=$k6GaugeOk (attendu 1) !"
}
if ($latP95 -ge 500.0) {
    throw ("ECHEC PERFORMANCE Section 4 : p(95) = {0:N2} ms >= 500 ms !" -f $latP95)
}

# Verification API REST du plan de salle apres le choc
$placesFinalResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/evenements/$LoadEventId/places"
if ($placesFinalResp.Status -ne 200) {
    throw "Echec relecture GET /api/evenements/$LoadEventId/places apres tir k6 (HTTP $($placesFinalResp.Status))"
}
$placesFinal    = ConvertFrom-JsonList -Json $placesFinalResp.Body
$nbApiBloquees  = @($placesFinal | Where-Object { $_.statut -eq 'BLOQUEE' }).Count
$nbApiLibres    = @($placesFinal | Where-Object { $_.statut -eq 'LIBRE' }).Count
if ($nbApiBloquees -ne $NbTargetPlaces -or $nbApiLibres -ne 0) {
    throw "ECHEC ETAT API : attendu $NbTargetPlaces places BLOQUEE et 0 LIBRE, recu BLOQUEE=$nbApiBloquees, LIBRE=$nbApiLibres."
}

# Verification mathematique directe dans PostgreSQL
$sqlResCountLines = Invoke-PsqlQuery -Sql "SELECT COUNT(*) FROM reservation WHERE evenement_id = '$LoadEventId' AND statut = 'EN_ATTENTE';"
$sqlResCount = [int]$sqlResCountLines[0]
if ($sqlResCount -ne $NbTargetPlaces) {
    throw "ECHEC SQL : attendu exactement $NbTargetPlaces reservations EN_ATTENTE en base, trouve $sqlResCount !"
}

$sqlDistinctClientsLines = Invoke-PsqlQuery -Sql "SELECT COUNT(DISTINCT client_id) FROM reservation WHERE evenement_id = '$LoadEventId' AND statut = 'EN_ATTENTE';"
$sqlDistinctClients = [int]$sqlDistinctClientsLines[0]
if ($sqlDistinctClients -ne $NbTargetPlaces) {
    throw "ECHEC SQL : attendu $NbTargetPlaces clients gagnants distincts, trouve $sqlDistinctClients !"
}

$sqlDoublonsLines = Invoke-PsqlQuery -Sql "SELECT COUNT(*) FROM (SELECT lr.place_id FROM ligne_reservation lr JOIN reservation r ON r.id = lr.reservation_id WHERE r.evenement_id = '$LoadEventId' AND r.statut IN ('EN_ATTENTE', 'PAYEE') GROUP BY lr.place_id HAVING COUNT(*) > 1) doublons;"
$sqlDoublons = [int]$sqlDoublonsLines[0]
if ($sqlDoublons -ne 0) {
    throw "SURVENTE DETECTEE EN BASE SQL : $sqlDoublons place(s) attribuee(s) a plusieurs reservations actives !"
}

$sqlPlacesBloqueesLines = Invoke-PsqlQuery -Sql "SELECT COUNT(*) FROM place WHERE evenement_id = '$LoadEventId' AND statut = 'BLOQUEE' AND reservation_id IS NOT NULL;"
$sqlPlacesBloquees = [int]$sqlPlacesBloqueesLines[0]
if ($sqlPlacesBloquees -ne $NbTargetPlaces) {
    throw "ECHEC SQL TABLE PLACE : attendu $NbTargetPlaces places BLOQUEE avec reservation_id non NULL, trouve $sqlPlacesBloquees !"
}

Write-Host ""
Write-Host "====================================================================="
Write-Host " BILAN COMPLET JOUR 5 : AUDIT, ADMIN, AES-256-GCM & CHARGE K6 [SUCCES]"
Write-Host "====================================================================="
Write-Host "  [RBAC]    client1 -> GET /api/audit & /api/admin/utilisateurs : HTTP 403"
Write-Host "  [F18]     Promotion ORGANISATEUR -> mfaEnAttenteConfiguration : true (CONFIGURE_TOTP)"
Write-Host "  [F19]     POST /api/admin/utilisateurs/{id}/revoquer-sessions : HTTP 204"
Write-Host "  [F20]     GET /api/audit (CONNEXION, CHANGEMENT_ROLE, REVOCATION_SESSION) : chiffreEnBase=true"
Write-Host "  [AES-GCM] PostgreSQL utilisateur.email_chiffre & journal_audit.details_chiffres : v1:... (0 PII en clair)"
Write-Host "  [K6 HTTPS] Requetes simultanees via https://nginx             : $NbLoadUsers VUs"
Write-Host "  [K6 201]   Reservations gagnantes creees (HTTP 201)           : $k6Nb201 / $NbTargetPlaces places"
Write-Host "  [K6 409]   Conflits propres rejetes (HTTP 409)                : $k6Nb409 / $ExpectedConflicts"
Write-Host "  [K6 ERR]   Erreurs 5xx / 429                                  : $k6NbErr"
Write-Host "  [SQL]      Reservations EN_ATTENTE=$sqlResCount | Places BLOQUEE=$sqlPlacesBloquees | Doublons survente=$sqlDoublons (ZERO SURVENTE)"
Write-Host ("  [LATENCE]  avg={0:N2} ms | p(50)={1:N2} ms | p(95)={2:N2} ms (< 500 ms) | p(99)={3:N2} ms | max={4:N2} ms" -f $latAvg, $latP50, $latP95, $latP99, $latMax)
Write-Host "====================================================================="
