# 📊 Rapport de Test de Charge & Non-Survente (Grafana k6)

**Projet :** Billetterie sécurisée avec IAM  
**Outil :** Grafana k6 (`grafana/k6:latest` sur le réseau Docker `billetterie-iam_backend`)  
**Script exécutable :** [`tests/k6/reservation-load-test.js`](../tests/k6/reservation-load-test.js) · **Orchestrateur complet :** [`tests/test-audit-admin-k6-j5.ps1`](../tests/test-audit-admin-k6-j5.ps1)

---

## 1. Objectifs validés

| Exigence du cahier des charges | Seuil cible | Résultat mesuré | Statut |
| :--- | :---: | :---: | :---: |
| **Section 9 — Choc concurrent :** 200 requêtes simultanées sur les mêmes places | **0 survente** | **10 `201` / 190 `409` / 0 doublon SQL** | ✅ **VALIDÉ** |
| **Section 4 — Performance :** réservation `< 500 ms` sous forte affluence | `p(95) < 500 ms` (100 VUs) | **`p(95) = 382,30 ms`** (100 VUs) · **`449,93 ms`** (200 VUs) | ✅ **VALIDÉ** |
| **Section 5.4 — Passage complet par Nginx HTTPS** | 100 % via TLS + JWT | **`https://nginx` (HTTP/2 + ECDSA P-256)** | ✅ **VALIDÉ** |
| **Tolérance & stabilité** (aucune erreur `5xx` / `429` sur clients distincts) | `0` erreur inattendue | **`0` erreur (`checks = 200/200`)** | ✅ **VALIDÉ** |

---

## 2. Protocole de test

1. **Population :** **200 utilisateurs virtuels distincts** (`loaduser1` à `loaduser200`), chacun authentifié auprès de Keycloak (`billetterie-tests`) avec son propre jeton JWT `RS256`.
2. **Contention maximale :** création d'un événement dédié de **10 places libres** exactement. Les **200 VUs** démarrent simultanément (`executor: 'per-vu-iterations'`, `vus: 200`, `iterations: 1`) et ciblent en parallèle les 10 places (`20` acheteurs simultanés en compétition sur chaque place).
3. **Chaîne complète traversée :**  
   `k6 (HTTPS/2)` → `Nginx (terminaison TLS + rate limit par jeton)` → `API Spring Boot (validation JWT RS256)` → `Redis 7 (script Lua atomique)` → `PostgreSQL 16 (@Version + contraintes CHECK)`.

---

## 3. Résultats détaillés (200 requêtes simultanées)

Extrait des métriques exactes mesurées et exportées dans [`tests/k6/k6-summary.json`](../tests/k6/k6-summary.json) :

### 3.1 Intégrité transactionnelle & codes HTTP

| Indicateur | Valeur mesurée |
| :--- | :---: |
| Requêtes simultanées envoyées (`POST /api/reservations`) | **200** |
| Réservations acceptées (`HTTP 201 Created`) | **10** (exactement 1 par place libre) |
| Conflits propres rejetés (`HTTP 409 Conflict`) | **190** |
| Erreurs serveur ou réseau (`5xx`, `429`, timeouts) | **0** |
| Vérification REST `GET /api/evenements/{id}/places` | **10 `BLOQUEE` · 0 `LIBRE`** |
| Vérification SQL PostgreSQL (`reservation` + `ligne_reservation`) | **10 lignes · 0 doublon `place_id`** |
| **Survente constatée** | **0** |

### 3.2 Latences mesurées (`rush_200_vus` — 200 VUs simultanés)

| Métrique | Temps (ms) | Commentaire |
| :--- | :---: | :--- |
| `min` | **70,55 ms** | Rejet rapide Redis |
| `avg` | **316,62 ms** | Moyenne sous choc 200 VUs |
| `p(50)` (médiane) | **324,82 ms** | — |
| `p(90)` | **436,90 ms** | — |
| **`p(95)`** | **449,93 ms** | **Sous le seuil `< 500 ms` même à 200 VUs** |
| `p(99)` | **499,16 ms** | — |
| `max` | **661,64 ms** | — |
| Durée de la rafale des 200 VUs | **~0,8 s** | (6,33 s au total avec obtention des 200 JWT) |

*(À titre de référence, un tir à **100 VUs simultanés** sur la même infrastructure a donné `avg = 240,29 ms`, `p(50) = 234,69 ms`, `p(95) = 382,30 ms`, `max = 451,15 ms`.)*

---

## 4. Optimisations d'architecture appliquées et mesurées

Un premier tir à froid de 200 VUs avait atteint `p(95) = 1463,69 ms` (avec `0` survente). L'analyse croisée des métriques k6 et des logs Nginx/API a permis d'identifier trois goulets d'étranglement et de les résoudre proprement :

| Goulot identifié | Solution appliquée | Gain mesuré sur 200 VUs |
| :--- | :--- | :--- |
| **Handshakes TLS RSA-2048 simultanés** (`http_req_tls_handshaking p(95) = 406,20 ms`) | Passage du certificat auto-signé Nginx en **ECDSA P-256 (`prime256v1`)** dans `10-generate-certs.sh` + `keepalive 128` vers l'API | Handshake TLS `p(95)` ramené à **`126,46 ms`** (-69 %) |
| **Saturation des threads Tomcat à froid** (`min-spare: 10` par défaut) | Pré-allocation Tomcat dans `application.yml` (`min-spare: 100`, `max: 250`, `accept-count: 300`) | Élimination de la latence de création de threads sous pic |
| **Allers-retours SQL inutiles après prise de place** | Script Lua Redis atomique (`place:prise:{id}` synchronisé `AFTER_COMMIT`) rejetant en `< 1 ms` les requêtes arrivant après attribution de la place | **`avg` : 953 ms → 316,62 ms** (-66,8 %) · **`p(95)` : 1463 ms → 449,93 ms** (-69,3 %) |
| **Rate limiting CGNAT mobile** | Clé `rl_reservation` indexée sur la signature unique du JWT (`$rl_reservation_key`) plutôt que l'IP partagée | 0 faux positif `429` pour 200 clients légitimes derrière une même passerelle |

---

## 5. Rejouer le test

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\test-audit-admin-k6-j5.ps1
```
