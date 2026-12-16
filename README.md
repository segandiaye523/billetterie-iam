# 🎟️ Billetterie sécurisée avec IAM

Plateforme complète de billetterie événementielle (contexte Sénégal : concerts, matchs, festivals) conçue pour éliminer la **survente**, les **faux billets**, les **erreurs de rapprochement Mobile Money** et les **contrôles d'entrée non fiables**.

> **Statut du projet : 5/5 jours livrés et vérifiés** (`docker compose up --build` · 16 tests unitaires JUnit 5 · 4 suites E2E PowerShell · tir de charge Grafana k6 à 200 requêtes simultanées = **0 survente**).

---

## Sommaire

1. [Fonctionnalités par rôle](#-fonctionnalités-par-rôle)
2. [Architecture technique](#-architecture-technique)
3. [Comment fonctionnent les garanties critiques](#-comment-fonctionnent-les-garanties-critiques)
4. [Démarrage rapide](#-démarrage-rapide)
5. [URLs et comptes de démonstration](#-urls-et-comptes-de-démonstration)
6. [Tests et validation complète](#-tests-et-validation-complète)
7. [Arborescence du projet](#-arborescence-du-projet)
8. [Documentation complémentaire](#-documentation-complémentaire)

---

## 👥 Fonctionnalités par rôle

| Rôle | Parcours et fonctionnalités implémentées |
| :--- | :--- |
| **Visiteur** *(non connecté)* | Consultation du catalogue publié avec recherche texte et filtres (lieu, date), plan de salle détaillé par catégorie/rang avec état des places en temps réel (**SSE + fallback polling 5 s**). |
| **Client** *(inscription libre-service)* | Sélection jusqu'à **6 places**, blocage temporaire **10 minutes** avec compte à rebours synchronisé sur l'horloge serveur, paiement simulé **Wave / Orange Money**, page **Mes billets** (QR PNG téléchargeable, copie/partage du JWT), réception asynchrone par **e-mail (Mailpit)**, demandes et historique de **remboursement**. |
| **Organisateur** *(MFA TOTP obligatoire)* | Tableau de bord KPI (ventes, taux de remplissage, recette FCFA), CRUD événements + publication/annulation, liste filtrable des billets, **remboursement direct ou approbation/refus** avec libération immédiate des places, **export CSV** protégé contre l'injection de formules. |
| **Contrôleur** *(interface mobile terrain)* | Design haute visibilité pour stade/concert : scan par **caméra en direct** (`jsQR`), import d'image QR PNG, **mode secours par saisie manuelle** (`jti` ou JWT), verdict clair (`VALIDE` / `DÉJÀ UTILISÉ` avec heure du 1er passage / `EXPIRÉ` / `INVALIDE`) et historique de la session. |
| **Administrateur** *(MFA TOTP obligatoire)* | Console d'administration : **journal d'audit** filtrable avec déchiffrement à la volée des détails stockés en **AES-256-GCM**, gestion des utilisateurs Keycloak, attribution des rôles (imposant automatiquement le MFA TOTP aux organisateurs/admins) et **révocation immédiate des sessions**. |

---

## 🏗️ Architecture technique

Seul **Nginx** expose des ports sur l'hôte (`80` → redirection HTTPS `301`, `443` TLS). Tous les autres services communiquent uniquement sur le réseau privé Docker `backend`.

```mermaid
flowchart LR
    B["Navigateur / Mobile"] -- "HTTPS :443 (TLS ECDSA)" --> N["Nginx 1.27\n(TLS, Headers, Rate Limit, SPA Angular 19)"]
    S["Simulateur Wave / OM"] -- "HTTPS :443\nWebhook HMAC-SHA256" --> N
    N -- "/auth/*" --> K["Keycloak 26\n(OIDC PKCE, RBAC, MFA TOTP)"]
    N -- "/api/* (REST + SSE)" --> A["API Spring Boot 3.4\n(Java 21 Resource Server)"]
    N -- "/mail/*" --> M["Mailpit\n(Webmail & SMTP de démo)"]
    A -- "JWKS & Admin REST\n(réseau interne)" --> K
    A -- "JPA @Version + Flyway" --> PG[("PostgreSQL 16\n(billetterie + keycloak)")]
    A -- "Verrous Lua + Idempotence" --> R[("Redis 7")]
    A -- "SMTP @Async" --> M
    K --> PG
```

### Stack & choix clés

- **Frontend :** Angular 19 (composants standalone, signaux, modules lazy-loaded par rôle, `angular-oauth2-oidc` en Authorization Code + PKCE `S256`, décodeur QR pur JS `jsQR` compatible CSP `'self'`).
- **Backend :** Spring Boot 3.4 / Java 21, Spring Security OAuth2 Resource Server (stateless), Spring Data JPA, Flyway (`V1` à `V5`), ZXing (QR PNG), Spring Mail, Springdoc OpenAPI / Swagger.
- **IAM :** Keycloak 26 servi sous `/auth` avec realm préconfiguré importé automatiquement (`realm-billetterie.json`), politique de mots de passe robuste, protection anti brute-force et MFA TOTP obligatoire pour `ORGANISATEUR` et `ADMIN`.
- **Sécurité réseau Nginx :** TLS 1.2/1.3 (certificat ECDSA P-256 auto-généré au 1er lancement), `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, et 5 zones de *rate limiting*.

---

## 🔒 Comment fonctionnent les garanties critiques

### 1. Zéro survente (Double barrière Redis + PostgreSQL)
1. **Couche 1 — Redis (`RedisPlaceLock`) :** avant d'ouvrir une transaction SQL, un script Lua atomique vérifie l'indicateur rapide `place:prise:{id}` (rejet en `< 1 ms` si déjà attribuée) et pose un verrou distribué `SET lock:place:{id} <token> NX PX 5000` dans un **ordre trié par UUID** (empêchant tout interblocage).
2. **Couche 2 — PostgreSQL (`Place` + `Reservation`) :** verrou optimiste JPA (`@Version`), contrainte SQL `CHECK (ck_place_coherence)` garantissant qu'une place libre n'a pas de propriétaire, et index unique partiel empêchant un client de cumuler plusieurs paniers en attente sur un même événement.
3. **Libération automatique :** une tâche planifiée (`ReservationExpirationScheduler`) scanne toutes les 15 s les réservations échues (> 10 min) et libère atomiquement les places avec notification SSE `AFTER_COMMIT`.

### 2. Paiement Mobile Money fiable & idempotent
- L'endpoint public `POST /api/paiements/webhook` vérifie la signature **`HMAC-SHA256`** sur le corps brut exact en temps constant (`MessageDigest.isEqual` → `HTTP 401` si falsifié).
- Une double barrière d'idempotence (**Redis TTL 24 h + table `webhook_event` + verrou pessimiste SQL**) garantit qu'un même événement rejoué 2 ou 10 fois retourne `DEJA_TRAITE` sans jamais créer de billet en double.

### 3. Billets QR infalsifiables & anti-rejeu atomique
- Chaque billet génère un **JWT signé `RS256`** (paire RSA-2048 avec `kid` pour la rotation de clés) contenant exclusivement `jti`, `event_id`, `place_id`, `iat`, `exp` — **zéro donnée personnelle** dans le QR code.
- En base, l'API stocke le `jti` unique, le **hash `SHA-256` du JWT** et un index unique partiel `ux_billet_place_actif`.
- Au contrôle (`POST /api/billets/valider`), l'API vérifie la signature `RS256` + le hash `SHA-256`, puis exécute une unique requête atomique :
  ```sql
  UPDATE billet
  SET statut = 'UTILISE', date_scan = :now, controleur_id = :ctrl
  WHERE jti = :jti AND jwt_hash = :hash AND statut = 'VALIDE' AND expires_at > :now;
  ```
  Sous scans simultanés, un seul passage obtient `1` ligne (`VALIDE`) ; tous les autres lisent `DEJA_UTILISE` avec l'horodatage exact du premier scan.

### 4. Protection des données personnelles (`AES-256-GCM`) & Audit
- Les données nominatives (`utilisateur.email_chiffre`, `nom_complet_chiffre`) et les métadonnées sensibles du journal d'audit (`journal_audit.details_chiffres` : IP cliente, e-mail, changements de rôle) sont chiffrées avant stockage en **`AES/GCM/NoPadding` (256 bits, IV aléatoire 96 bits, tag 128 bits, préfixe `v1:`)** via `AesGcmCryptoService`.

---

## 🚀 Démarrage rapide

### Prérequis
- **Docker Desktop** (Compose v2). Maven, Node.js, OpenSSL et k6 s'exécutent dans les conteneurs : rien d'autre à installer.
- Ports **80** et **443** libres sur la machine.

### Lancement

```bash
cp .env.example .env          # facultatif : des valeurs de démo par défaut sont fournies
docker compose up --build -d
```

> Au premier lancement, le build Maven (incluant les 16 tests unitaires JUnit 5) et Angular prend environ 3 à 5 minutes. Les builds suivants réutilisent les caches BuildKit.

Ouvrir ensuite **https://localhost** dans le navigateur et accepter le certificat auto-signé (généré automatiquement dans le volume `nginx_certs`).

---

## 🌐 URLs et comptes de démonstration

| Service | URL | Identifiants / Rôle |
| :--- | :--- | :--- |
| **Application Web (Angular)** | https://localhost | Voir comptes ci-dessous |
| **Boîte e-mail de démo (Mailpit)** | https://localhost/mail/ | Consultation libre des billets envoyés par e-mail |
| **Swagger / OpenAPI** | https://localhost/api/swagger-ui.html | Documentation interactive + spécification `/api/docs` |
| **Console Admin Keycloak** | https://localhost/auth/admin/ | `admin` / `admin_secret` |
| **Mon compte Keycloak (MFA / Sessions)** | https://localhost/auth/realms/billetterie/account/ | Compte connecté |

### Comptes préconfigurés (realm `billetterie`)

| Utilisateur | Mot de passe | Rôle(s) | MFA (TOTP) |
| :--- | :--- | :--- | :--- |
| `client1` *(et `client2`..`client10`)* | `Client@2026` | `CLIENT` | Optionnel |
| `orga1` | `Orga@2026` | `CLIENT`, `ORGANISATEUR` | **Obligatoire** (configuration TOTP à la 1re connexion) |
| `controleur1` | `Ctrl@2026` | `CONTROLEUR` | Optionnel |
| `admin1` | `Admin@2026` | `ADMIN` | **Obligatoire** (configuration TOTP à la 1re connexion) |

> L'inscription en libre-service via l'écran de connexion attribue automatiquement le rôle `CLIENT`.

---

## ✅ Tests et validation complète

### 1. Tests unitaires JUnit 5 (exécutés à chaque build `api`)
Quatre suites autonomes valident la cryptographie et les invariants métier :
- `AesGcmCryptoServiceTest` (chiffrement/déchiffrement, IV aléatoire, intégrité GCM)
- `QrJwtServiceTest` (signature `RS256`, rotation `kid`, rejet altération/expiration, absence de PII)
- `HmacWebhookVerificationTest` (vérification `HMAC-SHA256` temps constant)
- `DomaineConcurrenceTest` (transitions `Place`, `Reservation`, `Evenement`)

### 2. Suites de tests automatisés E2E & Test de charge k6 (Windows PowerShell)

```powershell
# J2 : 10 clients simultanés sur la même place (1x HTTP 201, 9x HTTP 409) + libération
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\test-concurrence-j2.ps1

# J3 : Paiement Wave, rejet faux HMAC (401), idempotence webhook (3x = 1 billet), JWT RS256 sans PII, Mailpit
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\test-paiement-j3.ps1

# J4 : RBAC 403, anti-falsification QR, 5 scans concurrents (1 VALIDE + 4 DEJA_UTILISE), secours JTI, remboursement + CSV
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\test-controle-remboursement-j4.ps1

# J5 : Audit F20, MFA auto F18, révocation F19, preuve SQL AES-256-GCM + k6 200 VUs simultanés (0 survente, p95 < 500 ms)
powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\test-audit-admin-k6-j5.ps1
```

### Synthèse des critères de validation (Section 9)

- **200 requêtes simultanées k6 sur 10 places (HTTPS Nginx) :** **10 `201`**, **190 `409`**, **0 erreur**, **0 survente** (`p(50) = 324,82 ms`, **`p(95) = 449,93 ms`**).
- **Webhook rejoué 2+ fois :** `DEJA_TRAITE`, **1 seul billet** généré.
- **Même QR scanné simultanément 5 fois :** **1 `VALIDE`**, **4 `DEJA_UTILISE`**.
- **RBAC strict :** client bloqué en `HTTP 403` sur `/api/organisateur/*`, `/api/billets/valider`, `/api/audit`, `/api/admin/*`.

---

## 📁 Arborescence du projet

```text
billetterie-iam/
├── docker-compose.yml              # Orchestration des 6 services (nginx, keycloak, api, postgres, redis, mailpit)
├── .env.example
├── infra/
│   ├── nginx/                      # Dockerfile multi-stage (Angular + Nginx), nginx.conf, snippets sécurité/CSP, ECDSA certs
│   ├── keycloak/                   # realm-billetterie.json (rôles, clients PKCE & tests, politiques MFA/brute-force)
│   └── postgres/                   # init-databases.sql (bases billetterie et keycloak)
├── backend/                        # API Spring Boot 3.4 (Java 21)
│   └── src/
│       ├── main/java/sn/billetterie/
│       │   ├── BilletterieApplication.java
│       │   ├── config/             # SecurityConfig, KeycloakRealmRoleConverter, OpenApiConfig, TimeConfig
│       │   ├── controller/         # 16 contrôleurs REST (public, client, organisateur, contrôleur, admin, invité, simulateurs)
│       │   ├── dto/                # Records d'entrée/sortie de l'API, regroupés par domaine (EvenementDtos, ReservationDtos…)
│       │   ├── mapper/             # Conversions entité → DTO (Evenement, Reservation, Billet, Remboursement, Sponsor, Audit)
│       │   ├── entity/             # 15 entités JPA (Evenement, Place, Reservation, Paiement, Billet, Sponsor, Utilisateur, JournalAudit…)
│       │   ├── enums/              # 14 énumérations (statuts, rôles d'audit, opérateurs, canaux de livraison…)
│       │   ├── repository/         # JpaRepository + requêtes atomiques anti-rejeu / libération
│       │   ├── service/            # Logique métier : RedisPlaceLock, ReservationService, PaiementService, QrJwtService, ControleBilletService, AesGcmCryptoService…
│       │   ├── event/              # Événements applicatifs (BilletsEmisEvent, PlacesModifieesEvent) publiés après commit
│       │   ├── exception/          # Exceptions métier + GlobalExceptionHandler (ProblemDetail RFC 7807)
│       │   ├── scheduler/          # ReservationExpirationScheduler (libération auto à 10 min)
│       │   └── utils/              # Utilitaires sans état : JetonInvite (jetons 256 bits + SHA-256), NumeroWhatsApp (E.164)
│       ├── main/resources/db/migration/  # V1 à V8 (Flyway)
│       └── test/java/sn/billetterie/     # 6 suites unitaires JUnit 5 (24 tests)
├── frontend/                       # Application Angular 19 (standalone, lazy-loaded)
│   └── src/app/
│       ├── core/                   # auth/ (OIDC PKCE, guards, intercepteur) & api/ (client typé, modèles)
│       ├── shared/                 # Compte à rebours serveur-synchronisé, badges de statut
│       └── features/               # public/, client/, organisateur/, controleur/ (jsQR + secours), admin/, profil/
├── tests/
│   ├── k6/                         # reservation-load-test.js (200 VUs) & k6-summary.json
│   └── test-*.ps1                  # Suites E2E J2, J3, J4 et J5
└── docs/
    ├── ARCHITECTURE.md             # Diagrammes détaillés (réseau, séquence double verrou, crypto, audit)
    ├── RAPPORT_TEST_CHARGE.md      # Rapport k6 détaillé (100 VUs & 200 VUs) et optimisations
    ├── GUIDE_DEMONSTRATION.md      # Scénario pas-à-pas pour la démonstration (10-12 min)
    └── openapi.json                # Spécification OpenAPI 3 exportée depuis l'API
```

---

## 📚 Documentation complémentaire

- [Dossier d'architecture technique](docs/ARCHITECTURE.md)
- [Rapport de test de charge Grafana k6](docs/RAPPORT_TEST_CHARGE.md)
- [Guide de démonstration pas-à-pas](docs/GUIDE_DEMONSTRATION.md)
- [Spécification OpenAPI 3 (JSON)](docs/openapi.json)

---

## 🗺️ Feuille de route

- [x] **J1** : Docker Compose, Nginx (TLS, headers, rate limit), realm Keycloak, squelettes API + Angular, SSO + RBAC
- [x] **J2** : Flyway, CRUD événements, réservation sans survente (Redis Lua + `@Version`), expiration auto 10 min, temps réel SSE
- [x] **J3** : Paiement simulé Wave / Orange Money, webhook HMAC-SHA256 idempotent, billets QR `RS256` + Mailpit asynchrone
- [x] **J4** : Contrôle mobile (`jsQR` caméra + saisie manuelle `jti`), anti-rejeu atomique, remboursements + libération SSE, export CSV
- [x] **J5** : Journal d'audit `F20`, chiffrement `AES-256-GCM`, console Admin IAM (`F18`/`F19`), tests JUnit 5, k6 200 VUs (`< 500 ms`, 0 survente), OpenAPI & documentation

## Commandes utiles

```bash
docker compose logs -f api keycloak nginx   # suivre les logs en direct
docker compose down                         # arrêter la plateforme
docker compose down -v                      # réinitialisation complète (bases, clés, certificats)
```

> **Note Keycloak :** le realm JSON n'est importé que lorsque la base `keycloak` est vide. Après modification de `infra/keycloak/realm-billetterie.json`, exécuter `docker compose down -v` avant de relancer.
