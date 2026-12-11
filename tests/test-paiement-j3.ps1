# =============================================================================
# Test de bout en bout J3 (QA & Sécurité) :
#   1. Authentification OIDC client1 + nettoyage d'une éventuelle réservation EN_ATTENTE
#   2. Sélection d'une place LIBRE + création d'une réservation (HTTP 201)
#   3. Initiation d'un paiement Mobile Money WAVE (HTTP 201)
#   4. F10 - Anti-falsification HMAC : signature invalide -> HTTP 401
#   5. F8 + F12 - Webhook HMAC-SHA256 valide (UTF-8 exact via --data-binary '@-') -> HTTP 200 TRAITE
#   6. F9 - Idempotence : 2e et 3e rejeux identiques -> DEJA_TRAITE + strictement 1 seul billet
#   7. Section 6 - Cryptographie & RGPD du QR : PNG Base64 + JWT RS256 (kid, jti, event_id, place_id, exp) sans PII
#   8. Passage de la place au statut VENDUE
#   9. F13 - Réception de l'e-mail asynchrone dans Mailpit pour client1@billetterie.sn
# =============================================================================
$ErrorActionPreference = 'Stop'

$BaseUrl    = 'https://localhost'
$EventId    = '11111111-1111-4111-8111-000000000001'
$ClientEmail = 'client1@billetterie.sn'
$HmacSecret = if ($env:WEBHOOK_HMAC_SECRET) { $env:WEBHOOK_HMAC_SECRET } else { 'change_me_hmac_secret_at_least_32_chars' }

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

# =============================================================================
# 1. Authentification OIDC client1 + nettoyage des réservations EN_ATTENTE
# =============================================================================
Write-Host "1. Authentification OIDC de client1..."
$tokResp = Invoke-Curl -Method 'POST' `
    -Url "$BaseUrl/auth/realms/billetterie/protocol/openid-connect/token" `
    -Headers @('Content-Type: application/x-www-form-urlencoded') `
    -FormBody 'grant_type=password&client_id=billetterie-tests&username=client1&password=Client%402026'

if ($tokResp.Status -ne 200) {
    throw "Échec d'authentification client1 (HTTP $($tokResp.Status)) : $($tokResp.Body)"
}
$tokJson = $tokResp.Body | ConvertFrom-Json
if (-not $tokJson.access_token) {
    throw "Token OIDC absent dans la réponse : $($tokResp.Body)"
}
$Token = $tokJson.access_token
$AuthHeaders = @("Authorization: Bearer $Token")
Write-Host "   -> Token OIDC obtenu pour client1."

Write-Host "2. Vérification et nettoyage d'éventuelles réservations EN_ATTENTE sur l'événement..."
$mesResResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/reservations/mes" -Headers $AuthHeaders
if ($mesResResp.Status -ne 200) {
    throw "Impossible de lister les réservations (HTTP $($mesResResp.Status)) : $($mesResResp.Body)"
}
$mesRes = ConvertFrom-JsonList -Json $mesResResp.Body
$enAttente = @($mesRes | Where-Object { $_.evenementId -eq $EventId -and $_.statut -eq 'EN_ATTENTE' })
foreach ($old in $enAttente) {
    $delResp = Invoke-Curl -Method 'DELETE' -Url "$BaseUrl/api/reservations/$($old.id)" -Headers $AuthHeaders
    if ($delResp.Status -ne 204 -and $delResp.Status -ne 200) {
        throw "Impossible d'annuler la réservation EN_ATTENTE $($old.id) (HTTP $($delResp.Status)) : $($delResp.Body)"
    }
    Write-Host "   -> Réservation EN_ATTENTE précédente annulée : $($old.id)"
}
if ($enAttente.Count -eq 0) {
    Write-Host "   -> Aucune réservation EN_ATTENTE bloquante."
}

# Relevé des messages Mailpit déjà présents avant le paiement (pour garantir la rejouabilité du test F13)
$idsMailsAvant = @()
$mailAvantResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/mail/api/v1/messages"
if ($mailAvantResp.Status -eq 200 -and -not [string]::IsNullOrWhiteSpace($mailAvantResp.Body)) {
    $mailAvantObj = $mailAvantResp.Body | ConvertFrom-Json
    if ($mailAvantObj -and $mailAvantObj.messages) {
        $idsMailsAvant = @($mailAvantObj.messages | ForEach-Object { $_.ID })
    }
}

# =============================================================================
# 2. Sélection d'une place LIBRE et création d'une réservation
# =============================================================================
Write-Host "3. Sélection d'une place LIBRE et création de la réservation..."
$placesResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/evenements/$EventId/places"
if ($placesResp.Status -ne 200) {
    throw "Impossible de récupérer les places (HTTP $($placesResp.Status)) : $($placesResp.Body)"
}
$places = ConvertFrom-JsonList -Json $placesResp.Body
$cible = $places | Where-Object { $_.statut -eq 'LIBRE' } | Select-Object -First 1
if (-not $cible) {
    throw "Aucune place LIBRE disponible sur l'événement $EventId."
}
Write-Host "   -> Place libre sélectionnée : $($cible.rang)$($cible.numero) ($($cible.id)) - $($cible.categorie)"

$resPayloadStr   = '{"evenementId":"' + $EventId + '","placeIds":["' + $cible.id + '"]}'
$resPayloadBytes = [System.Text.Encoding]::UTF8.GetBytes($resPayloadStr)
$resResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/reservations" `
    -Headers ($AuthHeaders + @('Content-Type: application/json')) `
    -BodyBytes $resPayloadBytes

if ($resResp.Status -ne 201) {
    throw "Échec de création de réservation (attendu HTTP 201, reçu $($resResp.Status)) : $($resResp.Body)"
}
$reservation = $resResp.Body | ConvertFrom-Json
$ResId = $reservation.id
Write-Host "   -> Réservation créée (HTTP 201) : id=$ResId, montantTotal=$($reservation.montantTotal), statut=$($reservation.statut)"

# =============================================================================
# 3. Initiation du paiement WAVE
# =============================================================================
Write-Host "4. Initiation du paiement Mobile Money (WAVE)..."
$initPayloadStr   = '{"reservationId":"' + $ResId + '","operateur":"WAVE","telephone":"771234567"}'
$initPayloadBytes = [System.Text.Encoding]::UTF8.GetBytes($initPayloadStr)
$initResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/paiements/initier" `
    -Headers ($AuthHeaders + @('Content-Type: application/json')) `
    -BodyBytes $initPayloadBytes

if ($initResp.Status -ne 201) {
    throw "Échec d'initiation du paiement (attendu HTTP 201, reçu $($initResp.Status)) : $($initResp.Body)"
}
$paiement = $initResp.Body | ConvertFrom-Json
if ($paiement.statut -ne 'INITIE' -or -not $paiement.paiementId -or -not $paiement.referenceExterne) {
    throw "Réponse d'initiation de paiement inattendue : $($initResp.Body)"
}
$PaiementId = $paiement.paiementId
$RefExterne = $paiement.referenceExterne
Write-Host "   -> Paiement initié (HTTP 201) : paiementId=$PaiementId, ref=$RefExterne, tel=$($paiement.telephoneMasque), statut=$($paiement.statut)"

# Préparation du payload JSON brut exact du webhook
$WebhookEventId   = [guid]::NewGuid().ToString()
$webhookJson      = '{"eventId":"' + $WebhookEventId + '","paiementId":"' + $PaiementId + '","referenceExterne":"' + $RefExterne + '","statut":"SUCCES"}'
$webhookBytes     = [System.Text.Encoding]::UTF8.GetBytes($webhookJson)

# =============================================================================
# 4. Test Sécurité F10 : Anti-falsification HMAC -> HTTP 401
# =============================================================================
Write-Host "5. [Sécurité F10] Envoi du webhook avec signature HMAC falsifiée (sha256=0000deadbeef)..."
$badResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/paiements/webhook" `
    -Headers @(
        'Content-Type: application/json',
        "X-Idempotency-Key: $WebhookEventId",
        'X-Webhook-Signature: sha256=0000deadbeef'
    ) `
    -BodyBytes $webhookBytes

if ($badResp.Status -ne 401) {
    throw "ÉCHEC F10 : signature falsifiée aurait dû renvoyer HTTP 401, reçu HTTP $($badResp.Status) ($($badResp.Body))"
}
Write-Host "   -> Rejet confirmé : HTTP 401 Unauthorized."

# =============================================================================
# 5. Test Paiement & Billets F8 + F12 : Webhook HMAC-SHA256 valide -> HTTP 200 TRAITE
# =============================================================================
Write-Host "6. [Paiement F8 + F12] Calcul HMAC-SHA256 UTF-8 et envoi du 1er webhook valide..."
$hmacHex = Get-HmacSha256Hex -Secret $HmacSecret -PayloadBytes $webhookBytes
$webhookHeaders = @(
    'Content-Type: application/json',
    "X-Idempotency-Key: $WebhookEventId",
    "X-Webhook-Signature: sha256=$hmacHex"
)

$wh1Resp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/paiements/webhook" `
    -Headers $webhookHeaders `
    -BodyBytes $webhookBytes

if ($wh1Resp.Status -ne 200) {
    throw "ÉCHEC F8 : le webhook valide a renvoyé HTTP $($wh1Resp.Status) : $($wh1Resp.Body)"
}
$wh1 = $wh1Resp.Body | ConvertFrom-Json
if ($wh1.statut -ne 'TRAITE' -or $wh1.billetsGeneres -ne 1 -or $wh1.reservationId -ne $ResId) {
    throw "ÉCHEC F8/F12 : réponse webhook inattendue : $($wh1Resp.Body)"
}
Write-Host "   -> 1er appel accepté (HTTP 200) : statut=$($wh1.statut), billetsGeneres=$($wh1.billetsGeneres)"

# =============================================================================
# 6. Test Idempotence F9 : 2e et 3e rejeux identiques -> DEJA_TRAITE + 1 seul billet
# =============================================================================
Write-Host "7. [Idempotence F9] Rejeu du même webhook une 2e puis une 3e fois..."
foreach ($essai in 2..3) {
    $replayResp = Invoke-Curl -Method 'POST' -Url "$BaseUrl/api/paiements/webhook" `
        -Headers $webhookHeaders `
        -BodyBytes $webhookBytes
    if ($replayResp.Status -ne 200) {
        throw "ÉCHEC F9 (appel #$essai) : attendu HTTP 200, reçu HTTP $($replayResp.Status) ($($replayResp.Body))"
    }
    $replay = $replayResp.Body | ConvertFrom-Json
    if ($replay.statut -ne 'DEJA_TRAITE' -or $replay.billetsGeneres -ne 0) {
        throw "ÉCHEC F9 (appel #$essai) : attendu statut=DEJA_TRAITE et billetsGeneres=0, reçu : $($replayResp.Body)"
    }
    Write-Host "   -> Appel #$essai (HTTP 200) : statut=$($replay.statut), billetsGeneres=$($replay.billetsGeneres)"
}

$billetsResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/billets/mes-billets" -Headers $AuthHeaders
if ($billetsResp.Status -ne 200) {
    throw "Impossible de récupérer /api/billets/mes-billets (HTTP $($billetsResp.Status)) : $($billetsResp.Body)"
}
$tousBillets = ConvertFrom-JsonList -Json $billetsResp.Body
$billetsRes  = @($tousBillets | Where-Object { $_.reservationId -eq $ResId })
if ($billetsRes.Count -ne 1) {
    throw "ÉCHEC F9 : attendu strictement 1 billet pour la réservation $ResId, trouvé $($billetsRes.Count) !"
}
$billet = $billetsRes[0]
if ($billet.statut -ne 'VALIDE') {
    throw "ÉCHEC F12 : le billet généré n'est pas au statut VALIDE ($($billet.statut))."
}
Write-Host "   -> Vérification mes-billets : strictement 1 billet VALIDE (id=$($billet.id), jti=$($billet.jti))."

# =============================================================================
# 7. Test Cryptographie & Confidentialité du QR (Section 6)
# =============================================================================
Write-Host "8. [Crypto & RGPD] Inspection du PNG Base64 et du JWT RS256 du QR code..."
if (-not $billet.qrCodeDataUrl -or -not $billet.qrCodeDataUrl.StartsWith('data:image/png;base64,')) {
    throw "ÉCHEC QR : qrCodeDataUrl ne commence pas par 'data:image/png;base64,'."
}
if ($billet.qrCodeDataUrl.Length -le 'data:image/png;base64,'.Length) {
    throw "ÉCHEC QR : contenu PNG Base64 vide."
}

if ([string]::IsNullOrWhiteSpace($billet.qrPayload)) {
    throw "ÉCHEC QR : qrPayload (JWT RS256) absent."
}
$jwtParts = $billet.qrPayload.Split('.')
if ($jwtParts.Count -ne 3 -or [string]::IsNullOrWhiteSpace($jwtParts[2])) {
    throw "ÉCHEC QR : qrPayload n'est pas un JWT signé à 3 segments."
}

$jwtHeaderJson  = ConvertFrom-Base64Url -Segment $jwtParts[0]
$jwtPayloadJson = ConvertFrom-Base64Url -Segment $jwtParts[1]
$jwtHeader      = $jwtHeaderJson  | ConvertFrom-Json
$jwtClaims      = $jwtPayloadJson | ConvertFrom-Json

if ($jwtHeader.alg -ne 'RS256') {
    throw "ÉCHEC Crypto : algorithme JWT attendu 'RS256', reçu '$($jwtHeader.alg)'."
}
if ([string]::IsNullOrWhiteSpace($jwtHeader.kid)) {
    throw "ÉCHEC Crypto : en-tête JWT 'kid' manquant."
}
foreach ($claimRequis in @('jti', 'event_id', 'place_id', 'exp')) {
    $prop = $jwtClaims.PSObject.Properties[$claimRequis]
    if (-not $prop -or $null -eq $prop.Value -or [string]::IsNullOrWhiteSpace([string]$prop.Value)) {
        throw "ÉCHEC Crypto : claim obligatoire '$claimRequis' absent du JWT QR ($jwtPayloadJson)."
    }
}
if ($jwtClaims.jti -ne $billet.jti -or $jwtClaims.event_id -ne $EventId -or $jwtClaims.place_id -ne $cible.id) {
    throw "ÉCHEC Crypto : incohérence des claims JWT (jti/event_id/place_id) avec le billet réservé."
}

# Vérification stricte d'absence de toute donnée personnelle (RGPD / Section 6)
$champsInterdits = @('email', 'name', 'preferred_username', 'telephone', 'phone_number', 'given_name', 'family_name')
foreach ($champ in $champsInterdits) {
    if ($jwtClaims.PSObject.Properties[$champ]) {
        throw "ÉCHEC RGPD : donnée personnelle '$champ' présente dans les claims du QR code !"
    }
}
$valeursSensibles = @('email', 'name', 'preferred_username', 'telephone', 'client1', $ClientEmail, '771234567')
foreach ($sensible in $valeursSensibles) {
    if ($jwtPayloadJson.IndexOf($sensible, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
        throw "ÉCHEC RGPD : chaîne sensible '$sensible' détectée dans le payload du QR ($jwtPayloadJson) !"
    }
}
Write-Host "   -> QR PNG Base64 valide + JWT alg=$($jwtHeader.alg), kid=$($jwtHeader.kid), zéro donnée personnelle."

# =============================================================================
# 8. Test État de la place -> VENDUE
# =============================================================================
Write-Host "9. Vérification du statut de la place sur l'événement..."
$placesApresResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/api/evenements/$EventId/places"
if ($placesApresResp.Status -ne 200) {
    throw "Impossible de relire les places de l'événement (HTTP $($placesApresResp.Status))."
}
$placeApres = (ConvertFrom-JsonList -Json $placesApresResp.Body) | Where-Object { $_.id -eq $cible.id } | Select-Object -First 1
if (-not $placeApres -or $placeApres.statut -ne 'VENDUE') {
    throw "ÉCHEC État place : attendu 'VENDUE', reçu '$($placeApres.statut)'."
}
Write-Host "   -> Place $($cible.rang)$($cible.numero) passée au statut VENDUE."

# =============================================================================
# 9. Test E-mail asynchrone F13 via API Mailpit
# =============================================================================
Write-Host "10. [E-mail asynchrone F13] Interrogation de Mailpit ($BaseUrl/mail/api/v1/messages)..."
$mailTrouve = $null
for ($attempt = 1; $attempt -le 5; $attempt++) {
    $mailResp = Invoke-Curl -Method 'GET' -Url "$BaseUrl/mail/api/v1/messages"
    if ($mailResp.Status -eq 200 -and -not [string]::IsNullOrWhiteSpace($mailResp.Body)) {
        $mailData = $mailResp.Body | ConvertFrom-Json
        if ($mailData -and $mailData.messages) {
            $candidats = @($mailData.messages | Where-Object {
                $destinataires = @($_.To | Where-Object { $_.Address -ieq $ClientEmail })
                $destinataires.Count -gt 0
            })
            $nouveaux = @($candidats | Where-Object { $idsMailsAvant -notcontains $_.ID })
            if ($nouveaux.Count -gt 0) {
                $mailTrouve = $nouveaux[0]
                break
            }
            if ($idsMailsAvant.Count -eq 0 -and $candidats.Count -gt 0) {
                $mailTrouve = $candidats[0]
                break
            }
        }
    }
    if ($attempt -lt 5) {
        Start-Sleep -Seconds 1
    }
}

if (-not $mailTrouve) {
    throw "ÉCHEC F13 : aucun nouvel e-mail de billet reçu pour $ClientEmail dans Mailpit après 5 essais."
}
Write-Host "   -> E-mail reçu dans Mailpit : ID=$($mailTrouve.ID), Sujet=""$($mailTrouve.Subject)"""

# =============================================================================
# Bilan final
# =============================================================================
Write-Host ""
Write-Host "====================================================================="
Write-Host " BILAN QA & SÉCURITÉ JOUR 3 : TOUS LES CRITÈRES SONT VALIDÉS"
Write-Host "====================================================================="
Write-Host " [OK] Authentification OIDC client1 & nettoyage rejouable"
Write-Host " [OK] Réservation place $($cible.rang)$($cible.numero) (HTTP 201 -> $ResId)"
Write-Host " [OK] Initiation paiement WAVE (HTTP 201 -> $RefExterne)"
Write-Host " [OK] F10 Anti-falsification HMAC (signature invalide -> HTTP 401)"
Write-Host " [OK] F8/F12 Webhook HMAC-SHA256 valide (HTTP 200 -> TRAITE, 1 billet)"
Write-Host " [OK] F9 Idempotence (2e & 3e rejeux -> DEJA_TRAITE, 1 seul billet en base)"
Write-Host " [OK] Section 6 QR PNG + JWT RS256 (kid=$($jwtHeader.kid)) sans aucune PII"
Write-Host " [OK] Cycle de vie place : LIBRE -> RESERVEE -> VENDUE"
Write-Host " [OK] F13 E-mail asynchrone reçu par $ClientEmail dans Mailpit"
Write-Host "====================================================================="
