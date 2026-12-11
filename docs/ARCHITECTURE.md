# 🏗️ Dossier d'Architecture Technique — Billetterie sécurisée avec IAM

Ce document synthétise l'architecture logicielle, réseau, transactionnelle et cryptographique de la plateforme **Billetterie sécurisée avec IAM**.

---

## 1. Vue d'ensemble des conteneurs et des flux réseau

Aucun service applicatif ou de données n'expose de port sur la machine hôte à l'exception du reverse proxy **Nginx** (`80` → redirection permanente `301` vers `443` TLS).

```mermaid
flowchart TB
    Client["Navigateur (Visiteur / Client / Organisateur / Contrôleur / Admin)"]
    Sim["Fournisseur Mobile Money simulé (Wave / Orange Money)"]
    K6["Grafana k6 (200 VUs simultanés)"]

    subgraph Docker["Réseau privé Docker (backend)"]
        Nginx["Nginx 1.27 (Terminaison TLS 1.2/1.3, HSTS, CSP, Rate Limiting, SPA Angular 19)"]
        Keycloak["Keycloak 26 (/auth — OIDC, PKCE S256, RBAC, MFA TOTP, Brute-Force Protection)"]
        API["API Spring Boot 3.4 / Java 21 (OAuth2 Resource Server, Flyway, SSE, ZXing, Mail)"]
        PG[("PostgreSQL 16 (BDD 'billetterie' + BDD 'keycloak')")]
        Redis[("Redis 7 (Verrous distribués Lua, Idempotence webhooks, Déduplication sessions)")]
        Mailpit["Mailpit (/mail — Serveur SMTP 1025 + Webmail de démo)"]
    end

    Client -- "HTTPS :443" --> Nginx
    Sim -- "HTTPS :443 POST /api/paiements/webhook (HMAC-SHA256)" --> Nginx
    K6 -- "HTTPS :443 POST /api/reservations" --> Nginx

    Nginx -- "/auth/*" --> Keycloak
    Nginx -- "/api/* (REST + SSE)" --> API
    Nginx -- "/mail/*" --> Mailpit

    API -- "JWKS + API Admin REST (HTTP interne :8080)" --> Keycloak
    API -- "JDBC + @Version + Contraintes ACID" --> PG
    API -- "SET NX PX + Lua + Clés d'idempotence" --> Redis
    API -- "SMTP @Async (AFTER_COMMIT)" --> Mailpit
    Keycloak -- "JDBC" --> PG
```

---

## 2. Architecture anti-survente (Double verrouillage)

Pour empêcher toute survente lors d'une mise en vente à très forte affluence (ex. match des Lions ou Grand Bal à Dakar Arena) :

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (Angular)
    participant N as Nginx (Rate Limit)
    participant R as Redis 7 (Couche 1)
    participant A as API Spring Boot
    participant P as PostgreSQL 16 (Couche 2)
    participant S as Abonnés SSE

    C->>N: POST /api/reservations {evenementId, placeIds}
    N->>A: Proxy HTTPS -> HTTP (clé de débit par jeton/IP)
    A->>R: Tri UUID des places + SET lock:place:{id} <token> NX PX 5000
    alt Verrou Redis déjà détenu par un concurrent
        R-->>A: Échec immédiat (non bloquant)
        A-->>C: HTTP 409 Conflict ("Place en cours de réservation")
    else Verrous Redis acquis
        A->>P: BEGIN TX
        A->>P: SELECT place ... + vérification statut == LIBRE
        A->>P: INSERT reservation (EN_ATTENTE, expires_at = now + 10 min)
        A->>P: UPDATE place SET statut='BLOQUEE', version=v+1 WHERE id=? AND version=v
        alt Conflit @Version ou contrainte CHECK SQL
            P-->>A: 0 ligne / OptimisticLockException -> ROLLBACK
            A->>R: Script Lua compare-and-delete
            A-->>C: HTTP 409 Conflict
        else Commit réussi
            P-->>A: COMMIT
            A->>R: Script Lua compare-and-delete (après commit)
            A--)S: Diffusion SSE AFTER_COMMIT (places -> BLOQUEE)
            A-->>C: HTTP 201 Created (compte à rebours 10:00)
        end
    end
```

- **Pourquoi deux couches ?**
  - **Redis (`RedisPlaceLock`)** absorbe la contention en mémoire en rejetant instantanément les doublons avant d'ouvrir une transaction JDBC, et acquiert les verrous par **ordre croissant d'UUID** pour éliminer tout risque d'interblocage (*deadlock*) sur les paniers multi-places.
  - **PostgreSQL (`@Version` + `CHECK ck_place_coherence` + index partiel `ux_reservation_active`)** constitue la source de vérité ACID : même si Redis redémarre ou subit une panne réseau (mode dégradé prévu dans `RedisPlaceLock`), PostgreSQL garantit mathématiquement **zéro survente**.

---

## 3. Sécurité des webhooks de paiement & Idempotence

```mermaid
flowchart LR
    W["POST /api/paiements/webhook"] --> H{"HMAC-SHA256 valide ? (MessageDigest.isEqual)"}
    H -- "Non" --> E401["HTTP 401 Unauthorized"]
    H -- "Oui" --> R1{"Clé présente dans Redis ?"}
    R1 -- "Oui" --> OK2["HTTP 200 DEJA_TRAITE (0 billet)"]
    R1 -- "Non" --> DB["TX SQL : SELECT Paiement FOR UPDATE + table webhook_event"]
    DB --> D1{"Déjà traité en base ?"}
    D1 -- "Oui" --> OK2
    D1 -- "Non" --> TX["Reservation -> PAYEE, Places -> VENDUE, Génération Billets RS256"]
    TX --> COMMIT["COMMIT -> Pose clé Redis TTL 24h + SSE + E-mail @Async"]
    COMMIT --> OK1["HTTP 200 TRAITE"]
```

---

## 4. Cryptographie des billets QR & Anti-rejeu atomique

1. **Émission (`QrJwtService`)** :
   - Signature asymétrique **JWS `RS256`** (paire RSA-2048 persistée dans le volume `qr_keys`, identifiée par `kid` dans l'en-tête JWS pour supporter la rotation de clés sans invalider les billets déjà émis).
   - Payload minimaliste conforme au principe de minimisation des données (RGPD / confidentialité) :
     `{ "jti": "<uuid>", "event_id": "<uuid>", "place_id": "<uuid>", "iat": ..., "exp": ... }`.
   - En base (`billet`) : stockage de `jti` (`UNIQUE`), de l'empreinte **`SHA-256`** hexadécimale du JWT (`jwt_hash`) et de l'index unique partiel `ux_billet_place_actif` (`WHERE statut IN ('VALIDE', 'UTILISE')`).

2. **Contrôle à l'entrée (`ControleBilletService`)** :
   - **Zéro validation côté client** : le terminal du contrôleur (caméra `jsQR` ou saisie manuelle de secours) transmet la chaîne brute à `POST /api/billets/valider`.
   - Vérification serveur de la signature `RS256` via `kid`, puis vérification en temps constant de `SHA-256(jwt) == billet.jwt_hash`.
   - **Consommation atomique en une seule instruction SQL** :
     ```sql
     UPDATE billet
     SET statut = 'UTILISE', date_scan = :now, controleur_id = :ctrl
     WHERE jti = :jti AND jwt_hash = :hash AND statut = 'VALIDE' AND expires_at > :now;
     ```
     Si 5 contrôleurs scannent le même QR simultanément, PostgreSQL verrouille la ligne et n'accorde `1 ligne modifiée` (`VALIDE`) qu'au premier ; les 4 autres reçoivent `0` et lisent `DEJA_UTILISE` avec l'horodatage exact du premier passage (`premierScanAt`).

---

## 5. Protection des données personnelles (AES-256-GCM) & Audit

- Les informations nominatives synchronisées depuis Keycloak (`utilisateur.email_chiffre`, `utilisateur.nom_complet_chiffre`) ainsi que les métadonnées sensibles du journal d'audit (`journal_audit.details_chiffres` : adresse IP cliente, e-mail, détails de rôle) sont chiffrées au niveau applicatif avec **`AES/GCM/NoPadding` (clé 256 bits, IV aléatoire `SecureRandom` de 96 bits par écriture, tag d'authentification de 128 bits)** au format `v1:<base64(iv || ciphertext || tag)>`.
- Seul un utilisateur disposant du rôle `ROLE_ADMIN` accédant à `GET /api/audit` déclenche le déchiffrement en mémoire pour consultation.
