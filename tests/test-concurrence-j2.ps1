# =============================================================================
# Test de concurrence J2 : 10 clients distincts tentent de réserver
# EXACTEMENT LA MÊME PLACE simultanément via https://localhost/api/reservations
# Résultat attendu : exactement 1 HTTP 201 (Created) et 9 HTTP 409 (Conflict).
# =============================================================================
$ErrorActionPreference = 'Stop'
$BaseUrl = 'https://localhost'
$EventId = '11111111-1111-4111-8111-000000000001'

Write-Host "1. Récupération d'une place LIBRE sur l'événement $EventId..."
$placesJson = curl.exe -ks "$BaseUrl/api/evenements/$EventId/places"
$places = $placesJson | ConvertFrom-Json
$cible = $places | Where-Object { $_.statut -eq 'LIBRE' } | Select-Object -First 1
if (-not $cible) {
    throw "Aucune place libre trouvée sur l'événement."
}
Write-Host "   -> Place cible : $($cible.rang)$($cible.numero) ($($cible.id))"

Write-Host "2. Obtention des tokens OIDC pour client1..client10..."
$tokens = @{}
foreach ($i in 1..10) {
    $user = "client$i"
    $resp = curl.exe -ks -X POST "$BaseUrl/auth/realms/billetterie/protocol/openid-connect/token" `
        -H "Content-Type: application/x-www-form-urlencoded" `
        -d "grant_type=password&client_id=billetterie-tests&username=$user&password=Client%402026" | ConvertFrom-Json
    if (-not $resp.access_token) {
        throw "Impossible d'obtenir un token pour $user : $($resp | ConvertTo-Json -Compress)"
    }
    $tokens[$user] = $resp.access_token
}
Write-Host "   -> 10 tokens obtenus."

Write-Host "3. Tir simultané de 10 requêtes POST /api/reservations sur la place $($cible.rang)$($cible.numero)..."
$pool = [runspacefactory]::CreateRunspacePool(10, 10)
$pool.Open()
$jobs = @()

$scriptBlock = {
    param($BaseUrl, $Token, $EventId, $PlaceId, $User)
    $payload = @{ evenementId = $EventId; placeIds = @($PlaceId) } | ConvertTo-Json -Compress
    $out = $payload | curl.exe -ks -w "`n%{http_code}" -X POST "$BaseUrl/api/reservations" `
        -H "Authorization: Bearer $Token" `
        -H "Content-Type: application/json" `
        --data-binary '@-'
    $lines = $out -split "`n"
    $code = [int]$lines[-1]
    $body = ($lines[0..($lines.Length - 2)] -join "`n")
    [PSCustomObject]@{ User = $User; Status = $code; Body = $body }
}

foreach ($i in 1..10) {
    $user = "client$i"
    $ps = [powershell]::Create().AddScript($scriptBlock).AddArgument($BaseUrl).AddArgument($tokens[$user]).AddArgument($EventId).AddArgument($cible.id).AddArgument($user)
    $ps.RunspacePool = $pool
    $jobs += [PSCustomObject]@{ Pipe = $ps; Handle = $ps.BeginInvoke() }
}

$resultats = foreach ($j in $jobs) {
    $j.Pipe.EndInvoke($j.Handle)
    $j.Pipe.Dispose()
}
$pool.Close()
$pool.Dispose()

$succes = @($resultats | Where-Object { $_.Status -eq 201 })
$conflits = @($resultats | Where-Object { $_.Status -eq 409 })
$autres = @($resultats | Where-Object { $_.Status -ne 201 -and $_.Status -ne 409 })

Write-Host ""
Write-Host "=== RÉSULTATS CONCURRENCE ==="
Write-Host "HTTP 201 (Réservé)  : $($succes.Count)"
Write-Host "HTTP 409 (Conflit)  : $($conflits.Count)"
Write-Host "Autres codes        : $($autres.Count)"

if ($succes.Count -ne 1 -or $conflits.Count -ne 9) {
    $resultats | Format-Table -AutoSize
    throw "ÉCHEC : attendu 1x 201 et 9x 409 !"
}

$gagnant = $succes[0]
$resObj = $gagnant.Body | ConvertFrom-Json
Write-Host "Gagnant : $($gagnant.User) -> réservation $($resObj.id) (expire à $($resObj.expiresAt))"

Write-Host "4. Vérification de l'annulation et libération immédiate de la place..."
$delCode = curl.exe -ks -o NUL -w "%{http_code}" -X DELETE "$BaseUrl/api/reservations/$($resObj.id)" `
    -H "Authorization: Bearer $($tokens[$gagnant.User])"
Write-Host "   DELETE /api/reservations/$($resObj.id) -> HTTP $delCode"

$apres = (curl.exe -ks "$BaseUrl/api/evenements/$EventId/places" | ConvertFrom-Json) | Where-Object { $_.id -eq $cible.id }
Write-Host "   Statut de la place après annulation : $($apres.statut)"
if ($apres.statut -ne 'LIBRE') {
    throw "ÉCHEC : la place aurait dû redevenir LIBRE !"
}
Write-Host "SUCCÈS TOTAL : ZÉRO SURVENTE + LIBÉRATION VALIDÉE !"
