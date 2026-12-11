# =============================================================================
# Test de bout en bout J4 (QA & Sécurité) :
#   Étape 1 : Authentification OIDC (client1, client2, controleur1) + provisionnement
#             autonome de orga_autotest via API Admin Keycloak (sans toucher à orga1)
#             + contrôle RBAC strict (client1 bloqué en HTTP 403 sur routes organisateur
#               et sur validation de billets)
#   Étape 2 : Création & publication d'un événement par orga_autotest + achat complet
#             de 2 billets distincts (client1 -> Billet1, client2 -> Billet2) via Wave + HMAC
#   Étape 3 : Sécurité QR & anti-falsification (Section 6 + F14) :
#             JWT signature altérée, JWT payload altéré et code inconnu -> valide=false, INVALIDE
#   Étape 4 : Anti-rejeu atomique sous concurrence (F15 + Section 9) :
#             5 scans simultanés (RunspacePool) du même qrPayload de Billet1 ->
#             exactement 1 VALIDE + 4 DEJA_UTILISE (premierScanAt renseigné),
#             mode secours MANUEL par UUID jti -> DEJA_UTILISE, historique /api/controleur/scans
#   Étape 5 : Remboursements & Export CSV (F11) :
#             - Billet1 déjà scanné (UTILISE) -> demande de remboursement refusée (HTTP 422)
#             - Billet2 non scanné -> demande client2 (HTTP 201 EN_ATTENTE), approbation
#               par orga_autotest (HTTP 200 APPROUVEE), place #2 redevenue LIBRE,
#               QR & JTI de Billet2 invalidés au contrôle (INVALIDE), export CSV vérifié
# =============================================================================
$ErrorActionPreference = 'Stop'

$BaseUrl         = if ($env:PUBLIC_URL) { $env:PUBLIC_URL } else { 'https://localhost' }
$HmacSecret      = if ($env:WEBHOOK_HMAC_SECRET) { $env:WEBHOOK_HMAC_SECRET } else { 'change_me_hmac_secret_at_least_32_chars' }
$KcAdminUser     = if ($env:KC_ADMIN_USER) { $env:KC_ADMIN_USER } else { 'admin' }
$KcAdminPassword = if ($env:KC_ADMIN_PASSWORD) { $env:KC_ADMIN_PASSWORD } else { 'admin_secret' }

$OrgaTestUser     = 'orga_autotest'
$OrgaTestPassword = 'OrgaTest@2026'

# -----------------------------------------------------------------------------
# Fonctions utilitaires compatibles Windows PowerShell 5.1
# Envoi binaire exact sur stdin de curl.exe (--data-binary "@-") sans ajout de
# CRLF parasite par le pipeline PowerShell et sans problème d'échappement JSON.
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
        throw "Réponse curl invalide sur $Method $Url : $rawOut"
    }
    $statusStr = $rawOut.Substring($idx + 1).Trim()
    $bodyStr   = $rawOut.Substring(0, $idx).TrimEnd("`r")
    return [PSCustomObject]@{
        Status = [int]$statusStr
        Body   = $bodyStr
    }
}

function Get-HmacSha256Hex {
    param(
        [Parameter(Mandatory = $true)][string]$Secret,
        [Parameter(Mandatory = $true)][byte[]]$PayloadBytes
    )
    $keyBytes = [System.Text.Encoding]::UTF8.GetBytes($Secret)
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    try {
        $hmac.Key = $keyBytes
        $hashBytes = $hmac.ComputeHash($PayloadBytes)
        return ([System.BitConverter]::ToString($hashBytes).Replace('-', '').ToLowerInvariant())
    } finally {
        $hmac.Dispose()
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

function ConvertTo-Base64Url {
    param([Parameter(Mandatory = $true)][string]$Text)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
    return [System.Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function ConvertFrom-Base64Url {
    param([Parameter(Mandatory = $true)][string]$Segment)
    $b64 = $Segment.Replace('-', '+').Replace('_', '/')
    switch ($b64.Length % 4) {
        2 { $b64 += '==' }
        3 { $b64 += '=' }
        0 { }
        default { throw "Segment Base64Url invalide (longueur=$($b64.Length))" }
    }
    $bytes = [System.Convert]::FromBase64String($b64)
    return [System.Text.Encoding]::UTF8.GetString($bytes)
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
        throw "Échec d'authentification OIDC pour '$Username' sur realm '$Realm' (HTTP $($resp.Status)) : $($resp.Body)"
    }
    $tokObj = $resp.Body | ConvertFrom-Json
    if (-not $tokObj.access_token) {
        throw "access_token absent pour '$Username' : $($resp.Body)"
    }
    return [string]$tokObj.access_token
}

function Ensure-OrgaAutoTestToken {
    Write-Host "   -> Authentification Admin Keycloak (realm master / admin-cli)..."
    $adminToken = Get-OidcToken -Realm 'master' -ClientId 'admin-cli' -Username $KcAdminUser -Password $KcAdminPassword
    $adminHeaders = @("Authorization: Bearer $adminToken")

    $searchUrl = "$BaseUrl/auth/admin/realms/billetterie/users?username=" + [System.Uri]::EscapeDataString($OrgaTestUser) + "&exact=true"
    $searchResp = Invoke-Curl -Method 'GET' -Url $searchUrl -Headers $adminHeaders
    if ($searchResp.Status -ne 200) {
        throw "Impossible de rechercher '$OrgaTestUser' via l'API Admin Keycloak (HTTP $($searchResp.Status)) : $($searchResp.Body)"
    }
    $foundUsers = ConvertFrom-JsonList -Json $searchResp.Body

    if ($foundUsers.Count -eq 0) {
        Write-Host "   -> Création du compte dédié '$OrgaTestUser' via l'API Admin Keycloak (sans toucher à orga1)..."
        $createUserObj = @{
            username        = $OrgaTestUser
            email           = 'orga_autotest@billetterie.sn'
            firstName       = 'Orga'
            lastName        = 'AutoTest'
            enabled         = $true
            emailVerified   = $true
            requiredActions = @()
            credentials     = @(
                @{
                    type      = 'password'
                    value     = $OrgaTestPassword
                    temporary = $false
                }
            )
        }
        $createBytes = [System.Text.Encoding]::UTF8.GetBytes(($createUserObj | ConvertTo-Json -Depth 5 -Compress))
        $createResp = Invoke-Curl -Method 'POST' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $createBytes

        if ($createResp.Status -ne 201 -and $createResp.Status -ne 204) {
            throw "Échec de création de '$OrgaTestUser' dans Keycloak (HTTP $($createResp.Status)) : $($createResp.Body)"
        }

        $searchAfter = Invoke-Curl -Method 'GET' -Url $searchUrl -Headers $adminHeaders
        $foundUsers  = ConvertFrom-JsonList -Json $searchAfter.Body
        if ($foundUsers.Count -eq 0) {
            throw "Utilisateur '$OrgaTestUser' introuvable après création dans Keycloak."
        }
    } else {
        Write-Host "   -> Compte dédié '$OrgaTestUser' déjà présent : synchronisation sans requiredActions..."
        $existingId = $foundUsers[0].id
        $updateUserObj = @{
            id              = $existingId
            username        = $OrgaTestUser
            email           = 'orga_autotest@billetterie.sn'
            firstName       = 'Orga'
            lastName        = 'AutoTest'
            enabled         = $true
            emailVerified   = $true
            requiredActions = @()
        }
        $updateBytes = [System.Text.Encoding]::UTF8.GetBytes(($updateUserObj | ConvertTo-Json -Depth 5 -Compress))
        $updResp = Invoke-Curl -Method 'PUT' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users/$existingId" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $updateBytes
        if ($updResp.Status -ne 204 -and $updResp.Status -ne 200) {
            throw "Échec de mise à jour de '$OrgaTestUser' (HTTP $($updResp.Status)) : $($updResp.Body)"
        }

        $pwdBytes = [System.Text.Encoding]::UTF8.GetBytes((@{
            type      = 'password'
            value     = $OrgaTestPassword
            temporary = $false
        } | ConvertTo-Json -Compress))
        $pwdResp = Invoke-Curl -Method 'PUT' `
            -Url "$BaseUrl/auth/admin/realms/billetterie/users/$existingId/reset-password" `
            -Headers ($adminHeaders + @('Content-Type: application/json')) `
            -BodyBytes $pwdBytes
        if ($pwdResp.Status -ne 204 -and $pwdResp.Status -ne 200) {
            throw "Échec de réinitialisation du mot de passe de '$OrgaTestUser' (HTTP $($pwdResp.Status)) : $($pwdResp.Body)"
        }
    }

    $orgaUserId = $foundUsers[0].id

    # Attribution idempotente du rôle realm ORGANISATEUR (et default-roles-billetterie)
    $roleResp = Invoke-Curl -Method 'GET' `
        -Url "$BaseUrl/auth/admin/realms/billetterie/roles/ORGANISATEUR" `
        -Headers $adminHeaders
    if ($roleResp.Status -ne 200) {
        throw "Impossible de lire le rôle ORGANISATEUR dans Keycloak (HTTP $($roleResp.Status)) : $($roleResp.Body)"
    }
    $roleMappingJson  = '[' + $roleResp.Body + ']'
    $roleMappingBytes = [System.Text.Encoding]::UTF8.GetBytes($roleMappingJson)
    $mapResp = Invoke-Curl -Method 'POST' `
        -Url "$BaseUrl/auth/admin/realms/billetterie/users/$orgaUserId/role-mappings/realm" `
        -Headers ($adminHeaders + @('Content-Type: application/json')) `
        -BodyBytes $roleMappingBytes
    if ($mapResp.Status -ne 204 -and $mapResp.Status -ne 200) {
        throw "Impossible d'attribuer le rôle ORGANISATEUR à '$OrgaTestUser' (HTTP $($mapResp.Status)) : $($mapResp.Body)"
    }

    return (Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username $OrgaTestUser -Password $OrgaTestPassword)
}

function Invoke-AchatBilletComplet {
    param(
        [Parameter(Mandatory = $true)][string]$ClientLabel,
        [Parameter(Mandatory = $true)][string]$ClientToken,
        [Parameter(Mandatory = $true)][string]$EventId,
        [Parameter(Mandatory = $true)]$Place,
        [Parameter(Mandatory = $true)][string]$Telephone
    )
    $clientHeaders = @("Authorization: Bearer $ClientToken")

    # 1. Réservation de la place
    $resJson  = '{"evenementId":"' + $EventId + '","placeIds":["' + $Place.id + '"]}'
    $resBytes = [System.Text.Encoding]::UTF8.GetBytes($resJson)
    $resResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/reservations" `
        -Headers ($clientHeaders + @('Content-Type: application/json')) `
        -BodyBytes $resBytes
    if ($resResp.Status -ne 201) {
        throw "[$ClientLabel] Échec création réservation (attendu HTTP 201, reçu $($resResp.Status)) : $($resResp.Body)"
    }
    $reservation = $resResp.Body | ConvertFrom-Json
    $resId = $reservation.id

    # 2. Initiation du paiement WAVE
    $initJson  = '{"reservationId":"' + $resId + '","operateur":"WAVE","telephone":"' + $Telephone + '"}'
    $initBytes = [System.Text.Encoding]::UTF8.GetBytes($initJson)
    $initResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/paiements/initier" `
        -Headers ($clientHeaders + @('Content-Type: application/json')) `
        -BodyBytes $initBytes
    if ($initResp.Status -ne 201) {
        throw "[$ClientLabel] Échec initiation paiement WAVE (attendu HTTP 201, reçu $($initResp.Status)) : $($initResp.Body)"
    }
    $paiement   = $initResp.Body | ConvertFrom-Json
    $paiementId = $paiement.paiementId
    $refExterne = $paiement.referenceExterne

    # 3. Webhook signé HMAC-SHA256
    $whEventId = [guid]::NewGuid().ToString()
    $whJson    = '{"eventId":"' + $whEventId + '","paiementId":"' + $paiementId + '","referenceExterne":"' + $refExterne + '","statut":"SUCCES"}'
    $whBytes   = [System.Text.Encoding]::UTF8.GetBytes($whJson)
    $hmacHex   = Get-HmacSha256Hex -Secret $HmacSecret -PayloadBytes $whBytes

    $whResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/paiements/webhook" `
        -Headers @(
            'Content-Type: application/json',
            "X-Idempotency-Key: $whEventId",
            "X-Webhook-Signature: sha256=$hmacHex"
        ) `
        -BodyBytes $whBytes
    if ($whResp.Status -ne 200) {
        throw "[$ClientLabel] Échec webhook paiement (attendu HTTP 200, reçu $($whResp.Status)) : $($whResp.Body)"
    }
    $whObj = $whResp.Body | ConvertFrom-Json
    if ($whObj.statut -ne 'TRAITE' -or $whObj.billetsGeneres -ne 1) {
        throw "[$ClientLabel] Réponse webhook inattendue : $($whResp.Body)"
    }

    # 4. Récupération du billet émis
    $billetsResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/billets/mes-billets" -Headers $clientHeaders
    if ($billetsResp.Status -ne 200) {
        throw "[$ClientLabel] Échec lecture /api/billets/mes-billets (HTTP $($billetsResp.Status)) : $($billetsResp.Body)"
    }
    $mesBillets = ConvertFrom-JsonList -Json $billetsResp.Body
    $billetsRes = @($mesBillets | Where-Object { $_.reservationId -eq $resId })
    if ($billetsRes.Count -ne 1) {
        throw "[$ClientLabel] Attendu 1 billet pour la réservation $resId, trouvé $($billetsRes.Count)."
    }
    $billet = $billetsRes[0]
    if ($billet.statut -ne 'VALIDE' -or [string]::IsNullOrWhiteSpace($billet.qrPayload) -or [string]::IsNullOrWhiteSpace([string]$billet.jti)) {
        throw "[$ClientLabel] Billet généré invalide ou incomplet : $($billetsResp.Body)"
    }

    return [PSCustomObject]@{
        ReservationId = $resId
        PaiementId    = $paiementId
        Billet        = $billet
        Place         = $Place
    }
}

# =============================================================================
# ÉTAPE 1 — Préparation OIDC & Contrôle RBAC strict (Section 9)
# =============================================================================
Write-Host "====================================================================="
Write-Host " ÉTAPE 1 — Authentification OIDC & Sécurité RBAC stricte"
Write-Host "====================================================================="

Write-Host "1.1 Obtention des tokens OIDC pour client1, client2 et controleur1..."
$TokenClient1    = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username 'client1'     -Password 'Client@2026'
$TokenClient2    = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username 'client2'     -Password 'Client@2026'
$TokenControleur = Get-OidcToken -Realm 'billetterie' -ClientId 'billetterie-tests' -Username 'controleur1' -Password 'Ctrl@2026'
Write-Host "   -> Tokens OIDC obtenus pour client1, client2 et controleur1."

Write-Host "1.2 Provisionnement autonome de '$OrgaTestUser' (rôle ORGANISATEUR) et obtention du token OIDC..."
$TokenOrga = Ensure-OrgaAutoTestToken
Write-Host "   -> Token OIDC obtenu pour $OrgaTestUser (orga1 non modifié)."

$HeadersClient1    = @("Authorization: Bearer $TokenClient1")
$HeadersClient2    = @("Authorization: Bearer $TokenClient2")
$HeadersControleur = @("Authorization: Bearer $TokenControleur")
$HeadersOrga       = @("Authorization: Bearer $TokenOrga")

Write-Host "1.3 [RBAC Section 9] Vérification d'interdiction d'accès de client1 aux routes organisateur et contrôleur..."
$rbacOrgaResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/organisateur/evenements" -Headers $HeadersClient1
if ($rbacOrgaResp.Status -ne 403) {
    throw "ÉCHEC RBAC : client1 sur GET /api/organisateur/evenements aurait dû recevoir HTTP 403, reçu HTTP $($rbacOrgaResp.Status) ($($rbacOrgaResp.Body))"
}
Write-Host "   -> client1 sur GET /api/organisateur/evenements -> HTTP 403 Forbidden [OK]"

$rbacScanBytes = [System.Text.Encoding]::UTF8.GetBytes('{"code":"00000000-0000-4000-8000-000000000000","mode":"MANUEL"}')
$rbacScanResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersClient1 + @('Content-Type: application/json')) `
    -BodyBytes $rbacScanBytes
if ($rbacScanResp.Status -ne 403) {
    throw "ÉCHEC RBAC : client1 sur POST /api/billets/valider aurait dû recevoir HTTP 403, reçu HTTP $($rbacScanResp.Status) ($($rbacScanResp.Body))"
}
Write-Host "   -> client1 sur POST /api/billets/valider        -> HTTP 403 Forbidden [OK]"

# =============================================================================
# ÉTAPE 2 — Création & publication d'un événement + Achat de 2 billets (client1, client2)
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " ÉTAPE 2 — Création d'événement par $OrgaTestUser & Achats Wave"
Write-Host "====================================================================="

$RunTag    = [guid]::NewGuid().ToString().Substring(0, 8)
$DateDebut = ([DateTime]::UtcNow.AddDays(30)).ToString('yyyy-MM-ddTHH:mm:ssZ')
$EvtTitre  = "Gala Sécurité J4 ($RunTag)"

$creerEvtObj = @{
    titre       = $EvtTitre
    description = "Événement automatisé QA & Sécurité Jour 4 ($RunTag)"
    lieu        = 'Grand Théâtre National de Dakar'
    dateDebut   = $DateDebut
    categories  = @(
        @{
            nom           = 'Carré Or'
            prix          = 15000
            capacite      = 10
            placesParRang = 5
        }
    )
}
$creerEvtBytes = [System.Text.Encoding]::UTF8.GetBytes(($creerEvtObj | ConvertTo-Json -Depth 5 -Compress))

Write-Host "2.1 Création de l'événement '$EvtTitre' par $OrgaTestUser..."
$creerEvtResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/organisateur/evenements" `
    -Headers ($HeadersOrga + @('Content-Type: application/json')) `
    -BodyBytes $creerEvtBytes
if ($creerEvtResp.Status -ne 201) {
    throw "Échec de création de l'événement (attendu HTTP 201, reçu $($creerEvtResp.Status)) : $($creerEvtResp.Body)"
}
$evtCree = $creerEvtResp.Body | ConvertFrom-Json
$EventId = $evtCree.id
Write-Host "   -> Événement créé (HTTP 201) : id=$EventId, statut=$($evtCree.statut), capacité=$($evtCree.capaciteTotale)"

Write-Host "2.2 Publication de l'événement $EventId..."
$pubEvtResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/organisateur/evenements/$EventId/publier" `
    -Headers ($HeadersOrga + @('Content-Type: application/json')) `
    -BodyBytes ([System.Text.Encoding]::UTF8.GetBytes('{}'))
if ($pubEvtResp.Status -ne 200) {
    throw "Échec de publication de l'événement (attendu HTTP 200, reçu $($pubEvtResp.Status)) : $($pubEvtResp.Body)"
}
$evtPublie = $pubEvtResp.Body | ConvertFrom-Json
if ($evtPublie.statut -ne 'PUBLIE') {
    throw "Statut après publication inattendu : $($evtPublie.statut)"
}
Write-Host "   -> Événement publié (HTTP 200) : statut=$($evtPublie.statut)"

$placesResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/evenements/$EventId/places"
if ($placesResp.Status -ne 200) {
    throw "Impossible de lire le plan de salle de $EventId (HTTP $($placesResp.Status)) : $($placesResp.Body)"
}
$placesLibres = @((ConvertFrom-JsonList -Json $placesResp.Body) | Where-Object { $_.statut -eq 'LIBRE' })
if ($placesLibres.Count -lt 2) {
    throw "Attendu au moins 2 places LIBRE sur l'événement $EventId, trouvé $($placesLibres.Count)."
}
$Place1 = $placesLibres[0]
$Place2 = $placesLibres[1]

Write-Host "2.3 Achat de la place #1 ($($Place1.rang)$($Place1.numero)) par client1..."
$Achat1  = Invoke-AchatBilletComplet -ClientLabel 'client1' -ClientToken $TokenClient1 -EventId $EventId -Place $Place1 -Telephone '771112233'
$Billet1 = $Achat1.Billet
Write-Host "   -> Billet1 émis : jti=$($Billet1.jti), place=$($Billet1.rang)$($Billet1.numero), statut=$($Billet1.statut)"

Write-Host "2.4 Achat de la place #2 ($($Place2.rang)$($Place2.numero)) par client2..."
$Achat2  = Invoke-AchatBilletComplet -ClientLabel 'client2' -ClientToken $TokenClient2 -EventId $EventId -Place $Place2 -Telephone '774445566'
$Billet2 = $Achat2.Billet
Write-Host "   -> Billet2 émis : jti=$($Billet2.jti), place=$($Billet2.rang)$($Billet2.numero), statut=$($Billet2.statut)"

# =============================================================================
# ÉTAPE 3 — Sécurité des QR codes & Anti-falsification (Section 6 + F14)
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " ÉTAPE 3 — Sécurité cryptographique des QR codes & Anti-falsification"
Write-Host "====================================================================="

$jwtSegments = $Billet1.qrPayload.Split('.')
if ($jwtSegments.Count -ne 3) {
    throw "qrPayload de Billet1 n'est pas un JWT à 3 segments."
}

# 3.1 Altération d'un octet au coeur de la signature RS256
$sigOrig   = $jwtSegments[2]
$charIndex = [Math]::Min(10, $sigOrig.Length - 2)
$altChar   = if ($sigOrig[$charIndex] -ceq 'A') { 'B' } else { 'A' }
$sigAlt    = $sigOrig.Substring(0, $charIndex) + $altChar + $sigOrig.Substring($charIndex + 1)
$jwtSigFalsifie = "$($jwtSegments[0]).$($jwtSegments[1]).$sigAlt"

Write-Host "3.1 Scan d'un JWT avec signature RS256 falsifiée..."
$scanSigBadBytes = [System.Text.Encoding]::UTF8.GetBytes((@{ code = $jwtSigFalsifie; mode = 'CAMERA' } | ConvertTo-Json -Compress))
$scanSigBadResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersControleur + @('Content-Type: application/json')) `
    -BodyBytes $scanSigBadBytes
if ($scanSigBadResp.Status -ne 200) {
    throw "Attendu HTTP 200 sur validation QR falsifié, reçu HTTP $($scanSigBadResp.Status) : $($scanSigBadResp.Body)"
}
$scanSigBad = $scanSigBadResp.Body | ConvertFrom-Json
if ($scanSigBad.valide -ne $false -or $scanSigBad.resultat -ne 'INVALIDE') {
    throw "ÉCHEC F14 (signature falsifiée) : attendu valide=false et resultat=INVALIDE, reçu : $($scanSigBadResp.Body)"
}
Write-Host "   -> Signature falsifiée rejetée : valide=$($scanSigBad.valide), resultat=$($scanSigBad.resultat)"

# 3.2 Altération des claims du payload JWT en conservant la signature originale
$payloadOrigJson = ConvertFrom-Base64Url -Segment $jwtSegments[1]
$payloadTampered = $payloadOrigJson.Replace([string]$Billet1.jti, [guid]::NewGuid().ToString())
$jwtPayloadFalsifie = "$($jwtSegments[0]).$(ConvertTo-Base64Url -Text $payloadTampered).$($jwtSegments[2])"

Write-Host "3.2 Scan d'un JWT avec payload modifié (falsification de jti)..."
$scanPayBadBytes = [System.Text.Encoding]::UTF8.GetBytes((@{ code = $jwtPayloadFalsifie; mode = 'CAMERA' } | ConvertTo-Json -Compress))
$scanPayBadResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersControleur + @('Content-Type: application/json')) `
    -BodyBytes $scanPayBadBytes
if ($scanPayBadResp.Status -ne 200) {
    throw "Attendu HTTP 200 sur validation payload falsifié, reçu HTTP $($scanPayBadResp.Status) : $($scanPayBadResp.Body)"
}
$scanPayBad = $scanPayBadResp.Body | ConvertFrom-Json
if ($scanPayBad.valide -ne $false -or $scanPayBad.resultat -ne 'INVALIDE') {
    throw "ÉCHEC F14 (payload falsifié) : attendu valide=false et resultat=INVALIDE, reçu : $($scanPayBadResp.Body)"
}
Write-Host "   -> Payload falsifié rejeté   : valide=$($scanPayBad.valide), resultat=$($scanPayBad.resultat)"

# 3.3 Scan d'un code inconnu
$codeInconnu = [guid]::NewGuid().ToString()
Write-Host "3.3 Scan d'un code billet inconnu ($codeInconnu)..."
$scanUnkBytes = [System.Text.Encoding]::UTF8.GetBytes((@{ code = $codeInconnu; mode = 'MANUEL' } | ConvertTo-Json -Compress))
$scanUnkResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersControleur + @('Content-Type: application/json')) `
    -BodyBytes $scanUnkBytes
if ($scanUnkResp.Status -ne 200) {
    throw "Attendu HTTP 200 sur code inconnu, reçu HTTP $($scanUnkResp.Status) : $($scanUnkResp.Body)"
}
$scanUnk = $scanUnkResp.Body | ConvertFrom-Json
if ($scanUnk.valide -ne $false -or $scanUnk.resultat -ne 'INVALIDE') {
    throw "ÉCHEC F14 (code inconnu) : attendu valide=false et resultat=INVALIDE, reçu : $($scanUnkResp.Body)"
}
Write-Host "   -> Code inconnu rejeté       : valide=$($scanUnk.valide), resultat=$($scanUnk.resultat)"

# =============================================================================
# ÉTAPE 4 — Anti-rejeu atomique sous concurrence (F15 + Critère Section 9)
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " ÉTAPE 4 — Anti-rejeu atomique (5 scans simultanés + secours manuel)"
Write-Host "====================================================================="

$NbScansConcurrents = 5
Write-Host "4.1 Tir simultané de $NbScansConcurrents requêtes POST /api/billets/valider sur le même QR de Billet1..."

$pool = [runspacefactory]::CreateRunspacePool($NbScansConcurrents, $NbScansConcurrents)
$pool.Open()
$jobs = @()

$scanScriptBlock = {
    param($BaseUrl, $ControleurToken, $QrPayload, $AttemptIndex)
    $jsonStr   = (@{ code = $QrPayload; mode = 'CAMERA' } | ConvertTo-Json -Compress)
    $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($jsonStr)

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'curl.exe'
    $psi.Arguments = '-ks -w "\n%{http_code}" -X POST -H "Authorization: Bearer ' + $ControleurToken + '" -H "Content-Type: application/json" --data-binary "@-" "' + $BaseUrl + '/api/billets/valider"'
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
    $code = [int]($rawOut.Substring($idx + 1).Trim())
    $body = $rawOut.Substring(0, $idx).TrimEnd("`r")
    [PSCustomObject]@{
        Attempt = $AttemptIndex
        Status  = $code
        Body    = $body
    }
}

foreach ($i in 1..$NbScansConcurrents) {
    $ps = [powershell]::Create().AddScript($scanScriptBlock).AddArgument($BaseUrl).AddArgument($TokenControleur).AddArgument($Billet1.qrPayload).AddArgument($i)
    $ps.RunspacePool = $pool
    $jobs += [PSCustomObject]@{ Pipe = $ps; Handle = $ps.BeginInvoke() }
}

$rawScanResults = foreach ($j in $jobs) {
    $j.Pipe.EndInvoke($j.Handle)
    $j.Pipe.Dispose()
}
$pool.Close()
$pool.Dispose()

$scanResults = @()
foreach ($r in $rawScanResults) {
    if ($r.Status -ne 200) {
        throw "Scan concurrent #$($r.Attempt) a renvoyé HTTP $($r.Status) au lieu de 200 : $($r.Body)"
    }
    $parsedObj = $r.Body | ConvertFrom-Json
    $scanResults += [PSCustomObject]@{
        Attempt = $r.Attempt
        Status  = $r.Status
        Parsed  = $parsedObj
        Body    = $r.Body
    }
}

$scansValides     = @($scanResults | Where-Object { $_.Parsed.resultat -eq 'VALIDE' -and $_.Parsed.valide -eq $true })
$scansDejaUtilise = @($scanResults | Where-Object { $_.Parsed.resultat -eq 'DEJA_UTILISE' -and $_.Parsed.valide -eq $false })

Write-Host "   -> Résultats des $NbScansConcurrents scans simultanés : VALIDE=$($scansValides.Count), DEJA_UTILISE=$($scansDejaUtilise.Count)"
if ($scansValides.Count -ne 1 -or $scansDejaUtilise.Count -ne ($NbScansConcurrents - 1)) {
    foreach ($sr in $scanResults) {
        Write-Host "      [#$($sr.Attempt)] HTTP $($sr.Status) -> $($sr.Body)"
    }
    throw "ÉCHEC ANTI-REJEU ATOMIQUE : attendu exactement 1 VALIDE et $($NbScansConcurrents - 1) DEJA_UTILISE !"
}
foreach ($du in $scansDejaUtilise) {
    if ([string]::IsNullOrWhiteSpace([string]$du.Parsed.premierScanAt)) {
        throw "ÉCHEC F15 : premierScanAt absent sur une réponse DEJA_UTILISE ($($du.Body))"
    }
}
Write-Host "   -> Anti-rejeu atomique validé : 1 seul gagnant VALIDE, 4 rejets DEJA_UTILISE avec premierScanAt=$($scansDejaUtilise[0].Parsed.premierScanAt)"

Write-Host "4.2 Test du mode secours MANUEL avec uniquement l'UUID jti de Billet1 ($($Billet1.jti))..."
$secoursBytes = [System.Text.Encoding]::UTF8.GetBytes((@{ code = [string]$Billet1.jti; mode = 'MANUEL' } | ConvertTo-Json -Compress))
$secoursResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersControleur + @('Content-Type: application/json')) `
    -BodyBytes $secoursBytes
if ($secoursResp.Status -ne 200) {
    throw "Échec appel mode secours MANUEL (HTTP $($secoursResp.Status)) : $($secoursResp.Body)"
}
$secours = $secoursResp.Body | ConvertFrom-Json
if ($secours.valide -ne $false -or $secours.resultat -ne 'DEJA_UTILISE' -or $secours.mode -ne 'MANUEL' -or [string]::IsNullOrWhiteSpace([string]$secours.premierScanAt)) {
    throw "ÉCHEC Mode secours MANUEL : attendu valide=false, resultat=DEJA_UTILISE, mode=MANUEL et premierScanAt renseigné, reçu : $($secoursResp.Body)"
}
Write-Host "   -> Mode secours MANUEL confirmé : resultat=$($secours.resultat), premierScanAt=$($secours.premierScanAt)"

Write-Host "4.3 Vérification de l'historique des scans du contrôleur (GET /api/controleur/scans)..."
$histResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/controleur/scans" -Headers $HeadersControleur
if ($histResp.Status -ne 200) {
    throw "Échec lecture GET /api/controleur/scans (HTTP $($histResp.Status)) : $($histResp.Body)"
}
$historique = ConvertFrom-JsonList -Json $histResp.Body
$histBillet1 = @($historique | Where-Object { [string]$_.jti -eq [string]$Billet1.jti })
$histValide  = @($histBillet1 | Where-Object { $_.resultat -eq 'VALIDE' })
$histRejeu   = @($histBillet1 | Where-Object { $_.resultat -eq 'DEJA_UTILISE' })
if ($histValide.Count -lt 1 -or $histRejeu.Count -lt 5) {
    throw "Historique des scans incomplet pour Billet1 : VALIDE=$($histValide.Count), DEJA_UTILISE=$($histRejeu.Count)"
}
Write-Host "   -> Historique contrôleur OK ($($historique.Count) entrées récentes, dont 1 VALIDE et $($histRejeu.Count) DEJA_UTILISE sur Billet1)."

# =============================================================================
# ÉTAPE 5 — Remboursements (refus sur billet scanné, approbation sur billet non scanné,
#           libération de la place, invalidation du QR et export CSV)
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " ÉTAPE 5 — Workflow de remboursement F11, libération & Export CSV"
Write-Host "====================================================================="

Write-Host "5.1 Tentative de remboursement par client1 sur sa réservation déjà scannée (Billet1 UTILISE)..."
$rembRefuseBytes = [System.Text.Encoding]::UTF8.GetBytes((@{
    reservationId = [string]$Achat1.ReservationId
    motif         = 'Tentative de remboursement après entrée en salle'
} | ConvertTo-Json -Compress))
$rembRefuseResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/remboursements" `
    -Headers ($HeadersClient1 + @('Content-Type: application/json')) `
    -BodyBytes $rembRefuseBytes
if ($rembRefuseResp.Status -ne 422) {
    throw "ÉCHEC F11 : le remboursement d'un billet déjà scanné aurait dû être rejeté en HTTP 422, reçu HTTP $($rembRefuseResp.Status) ($($rembRefuseResp.Body))"
}
Write-Host "   -> Rejet métier confirmé (HTTP 422 Unprocessable Entity) pour un billet déjà scanné."

Write-Host "5.2 Demande de remboursement par client2 sur sa réservation non scannée (Billet2)..."
$rembClient2Bytes = [System.Text.Encoding]::UTF8.GetBytes((@{
    reservationId = [string]$Achat2.ReservationId
    motif         = 'Déplacement professionnel imprévu'
} | ConvertTo-Json -Compress))
$rembClient2Resp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/remboursements" `
    -Headers ($HeadersClient2 + @('Content-Type: application/json')) `
    -BodyBytes $rembClient2Bytes
if ($rembClient2Resp.Status -ne 201) {
    throw "Échec création demande de remboursement client2 (attendu HTTP 201, reçu $($rembClient2Resp.Status)) : $($rembClient2Resp.Body)"
}
$demandeC2 = $rembClient2Resp.Body | ConvertFrom-Json
if ($demandeC2.statut -ne 'EN_ATTENTE' -or [string]$demandeC2.reservationId -ne [string]$Achat2.ReservationId) {
    throw "Demande de remboursement client2 inattendue : $($rembClient2Resp.Body)"
}
$DemandeId = $demandeC2.id
Write-Host "   -> Demande créée (HTTP 201) : id=$DemandeId, statut=$($demandeC2.statut), montant=$($demandeC2.montant) FCFA"

$mesRembResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/remboursements/mes" -Headers $HeadersClient2
if ($mesRembResp.Status -ne 200) {
    throw "Échec lecture GET /api/remboursements/mes (HTTP $($mesRembResp.Status)) : $($mesRembResp.Body)"
}
$mesRembList = ConvertFrom-JsonList -Json $mesRembResp.Body
if (-not ($mesRembList | Where-Object { [string]$_.id -eq [string]$DemandeId -and $_.statut -eq 'EN_ATTENTE' })) {
    throw "La demande $DemandeId n'apparaît pas en statut EN_ATTENTE dans GET /api/remboursements/mes."
}

Write-Host "5.3 Lecture des demandes par $OrgaTestUser (GET /api/organisateur/remboursements) et approbation..."
$orgaRembResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/organisateur/remboursements" -Headers $HeadersOrga
if ($orgaRembResp.Status -ne 200) {
    throw "Échec lecture GET /api/organisateur/remboursements (HTTP $($orgaRembResp.Status)) : $($orgaRembResp.Body)"
}
$orgaRembList = ConvertFrom-JsonList -Json $orgaRembResp.Body
$cibleDemande = $orgaRembList | Where-Object { [string]$_.id -eq [string]$DemandeId } | Select-Object -First 1
if (-not $cibleDemande -or $cibleDemande.statut -ne 'EN_ATTENTE') {
    throw "La demande $DemandeId est introuvable ou non EN_ATTENTE côté organisateur."
}

$approuverBytes = [System.Text.Encoding]::UTF8.GetBytes('{"commentaire":"Remboursement validé"}')
$approuverResp  = Invoke-Curl -Method 'POST' `
    -Url "$BaseUrl/api/organisateur/remboursements/$DemandeId/approuver" `
    -Headers ($HeadersOrga + @('Content-Type: application/json')) `
    -BodyBytes $approuverBytes
if ($approuverResp.Status -ne 200) {
    throw "Échec d'approbation du remboursement $DemandeId (attendu HTTP 200, reçu $($approuverResp.Status)) : $($approuverResp.Body)"
}
$demandeApprouvee = $approuverResp.Body | ConvertFrom-Json
if ($demandeApprouvee.statut -ne 'APPROUVEE') {
    throw "Statut après approbation attendu 'APPROUVEE', reçu '$($demandeApprouvee.statut)'."
}
Write-Host "   -> Remboursement approuvé (HTTP 200) : statut=$($demandeApprouvee.statut), commentaire='$($demandeApprouvee.commentaireOrganisateur)'"

Write-Host "5.4 Vérification de la remise en vente immédiate de la place #2 ($($Place2.rang)$($Place2.numero))..."
$placesApresRembResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/evenements/$EventId/places"
if ($placesApresRembResp.Status -ne 200) {
    throw "Échec relecture des places de l'événement $EventId (HTTP $($placesApresRembResp.Status))"
}
$planApres = ConvertFrom-JsonList -Json $placesApresRembResp.Body
$p1Apres   = $planApres | Where-Object { [string]$_.id -eq [string]$Place1.id } | Select-Object -First 1
$p2Apres   = $planApres | Where-Object { [string]$_.id -eq [string]$Place2.id } | Select-Object -First 1
if (-not $p2Apres -or $p2Apres.statut -ne 'LIBRE') {
    throw "ÉCHEC F11 : la place #2 remboursée aurait dû redevenir LIBRE, statut actuel = '$($p2Apres.statut)'."
}
if (-not $p1Apres -or $p1Apres.statut -ne 'VENDUE') {
    throw "Incohérence : la place #1 utilisée devrait rester VENDUE, statut actuel = '$($p1Apres.statut)'."
}
Write-Host "   -> Place #2 ($($Place2.rang)$($Place2.numero)) redevenue LIBRE ; Place #1 ($($Place1.rang)$($Place1.numero)) toujours VENDUE."

Write-Host "5.5 Tentative de contrôle d'accès avec Billet2 remboursé (par JTI manuel ET par QR JWT signé)..."
$scanRembJtiBytes = [System.Text.Encoding]::UTF8.GetBytes((@{ code = [string]$Billet2.jti; mode = 'MANUEL' } | ConvertTo-Json -Compress))
$scanRembJtiResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersControleur + @('Content-Type: application/json')) `
    -BodyBytes $scanRembJtiBytes
if ($scanRembJtiResp.Status -ne 200) {
    throw "Attendu HTTP 200 lors du contrôle manuel de Billet2 remboursé, reçu $($scanRembJtiResp.Status)"
}
$scanRembJti = $scanRembJtiResp.Body | ConvertFrom-Json
if ($scanRembJti.valide -ne $false -or $scanRembJti.resultat -ne 'INVALIDE') {
    throw "ÉCHEC Sécurité F11 : Billet2 remboursé (mode MANUEL) aurait dû renvoyer valide=false et INVALIDE, reçu : $($scanRembJtiResp.Body)"
}

$scanRembQrBytes = [System.Text.Encoding]::UTF8.GetBytes((@{ code = [string]$Billet2.qrPayload; mode = 'CAMERA' } | ConvertTo-Json -Compress))
$scanRembQrResp  = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/billets/valider" `
    -Headers ($HeadersControleur + @('Content-Type: application/json')) `
    -BodyBytes $scanRembQrBytes
if ($scanRembQrResp.Status -ne 200) {
    throw "Attendu HTTP 200 lors du scan QR de Billet2 remboursé, reçu $($scanRembQrResp.Status)"
}
$scanRembQr = $scanRembQrResp.Body | ConvertFrom-Json
if ($scanRembQr.valide -ne $false -or $scanRembQr.resultat -ne 'INVALIDE') {
    throw "ÉCHEC Sécurité F11 : Billet2 remboursé (mode CAMERA QR) aurait dû renvoyer valide=false et INVALIDE, reçu : $($scanRembQrResp.Body)"
}
Write-Host "   -> Billet2 remboursé refusé à l'entrée en MANUEL ($($scanRembJti.resultat)) et en CAMERA QR ($($scanRembQr.resultat))."

Write-Host "5.6 Vérification de la liste organisateur & de l'export CSV (GET /api/organisateur/evenements/$EventId/billets.csv)..."
$orgaBilletsResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/organisateur/evenements/$EventId/billets" -Headers $HeadersOrga
if ($orgaBilletsResp.Status -ne 200) {
    throw "Échec GET /api/organisateur/evenements/$EventId/billets (HTTP $($orgaBilletsResp.Status)) : $($orgaBilletsResp.Body)"
}
$orgaBillets = ConvertFrom-JsonList -Json $orgaBilletsResp.Body
$b1Orga = $orgaBillets | Where-Object { [string]$_.jti -eq [string]$Billet1.jti } | Select-Object -First 1
$b2Orga = $orgaBillets | Where-Object { [string]$_.jti -eq [string]$Billet2.jti } | Select-Object -First 1
if (-not $b1Orga -or $b1Orga.statut -ne 'UTILISE' -or -not $b2Orga -or $b2Orga.statut -ne 'REMBOURSE') {
    throw "Statuts inattendus dans /billets organisateur : Billet1=$($b1Orga.statut), Billet2=$($b2Orga.statut)"
}

$csvResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/organisateur/evenements/$EventId/billets.csv" -Headers $HeadersOrga
if ($csvResp.Status -ne 200) {
    throw "Échec téléchargement CSV organisateur (HTTP $($csvResp.Status)) : $($csvResp.Body)"
}
$csvClean = $csvResp.Body.TrimStart([char]0xFEFF)
$csvLines = @($csvClean -split "`r?`n" | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
if ($csvLines.Count -lt 3) {
    throw "Export CSV incomplet (attendu en-tête + 2 lignes de billets, reçu $($csvLines.Count) lignes) :`n$csvClean"
}
$expectedHeaderPrefix = 'jti;reservation_id;categorie;place;prix_fcfa;statut;'
if (-not $csvLines[0].StartsWith($expectedHeaderPrefix)) {
    throw "En-tête CSV inattendu : '$($csvLines[0])' (attendu préfixe '$expectedHeaderPrefix')"
}
$ligneBillet1 = $csvLines | Where-Object { $_.StartsWith("$([string]$Billet1.jti);") -and $_ -match ';UTILISE;' } | Select-Object -First 1
$ligneBillet2 = $csvLines | Where-Object { $_.StartsWith("$([string]$Billet2.jti);") -and $_ -match ';REMBOURSE;' } | Select-Object -First 1
if (-not $ligneBillet1) {
    throw "Ligne CSV UTILISE introuvable pour Billet1 ($($Billet1.jti)) dans :`n$csvClean"
}
if (-not $ligneBillet2) {
    throw "Ligne CSV REMBOURSE introuvable pour Billet2 ($($Billet2.jti)) dans :`n$csvClean"
}
Write-Host "   -> Export CSV validé ($($csvLines.Count) lignes : en-tête + Billet1 UTILISE + Billet2 REMBOURSE)."

# =============================================================================
# BILAN FINAL JOUR 4
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " BILAN QA & SÉCURITÉ JOUR 4 : TOUS LES CRITÈRES SONT VALIDÉS"
Write-Host "====================================================================="
Write-Host " [OK] OIDC client1, client2, controleur1 + orga_autotest autonome (orga1 intact)"
Write-Host " [OK] RBAC Section 9 : client1 bloqué en HTTP 403 sur /api/organisateur/* et /api/billets/valider"
Write-Host " [OK] Création & publication événement ($EventId) + 2 achats Wave/HMAC"
Write-Host " [OK] F14 Anti-falsification QR : signature RS256 altérée, payload altéré et code inconnu -> INVALIDE"
Write-Host " [OK] F15 Anti-rejeu atomique : 5 scans concurrents -> 1 VALIDE + 4 DEJA_UTILISE (premierScanAt)"
Write-Host " [OK] Mode secours MANUEL par UUID jti + journal d'audit /api/controleur/scans"
Write-Host " [OK] F11 Remboursement refusé (HTTP 422) sur billet déjà scanné (Billet1 UTILISE)"
Write-Host " [OK] F11 Remboursement approuvé sur Billet2 -> place $($Place2.rang)$($Place2.numero) redevenue LIBRE + QR révoqué"
Write-Host " [OK] Export CSV organisateur (/billets.csv) : lignes UTILISE et REMBOURSE conformes"
Write-Host "====================================================================="
