# 🎤 Support de Démonstration — Billetterie sécurisée avec IAM

Ce guide présente un **scénario de démonstration chronométré (10 à 12 minutes)** couvrant l'intégralité des exigences fonctionnelles (**F1 à F20**), des critères de sécurité et des critères de validation de la **Section 9** du cahier des charges.

---

## 0. Préparation avant la démonstration (1 min)

1. Vérifier que les **6 conteneurs** tournent et sont `healthy` :
   ```powershell
   docker compose ps
   ```
   *(Services actifs : `nginx`, `keycloak`, `api`, `postgres`, `redis`, `mailpit` — seul `nginx` expose `80` et `443`.)*

2. Préparer **3 fenêtres de navigateur** (ou 1 fenêtre normale + 1 fenêtre navigation privée + 1 profil) sur **https://localhost** :
   - **Fenêtre 1 (Client)** : `client1` / `Client@2026`
   - **Fenêtre 2 (Organisateur / Admin)** : `orga1` / `Orga@2026` (puis `admin1` / `Admin@2026`)
   - **Fenêtre 3 (Contrôleur mobile — F12 DevTools en vue mobile iPhone/Pixel)** : `controleur1` / `Ctrl@2026`
   - Onglet annexe : **https://localhost/mail/** (Boîte e-mail **Mailpit**) et **https://localhost/api/swagger-ui.html** (**Swagger OpenAPI**).

---

## 1. Point d'entrée unique Nginx, HTTPS & IAM Keycloak (2 min)

1. **Tout passe par Nginx en HTTPS** :
   - Montrer dans l'onglet *Réseau (Network)* du navigateur sur `https://localhost` les en-têtes de sécurité injectés par Nginx :
     `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
2. **Visiteur non connecté (F2, F3)** :
   - Filtrer le catalogue par lieu (*Diamniadio*) ou par mot-clé (*Youssou Ndour*).
   - Ouvrir le plan de salle : l'indicateur **« ● Temps réel actif »** confirme la connexion **SSE** (`/api/evenements/{id}/places/stream`).
3. **SSO OIDC + PKCE & Contrôle d'accès RBAC (F16, F17, Critère Section 9)** :
   - Se connecter avec `client1` (`Client@2026`).
   - Tenter d'accéder manuellement à `https://localhost/organisateur` → redirection immédiate vers **Accès refusé (403)** (et côté API, tout appel direct d'un client vers `/api/organisateur/*` ou `/api/billets/valider` renvoie **`HTTP 403 Forbidden`**).
4. **MFA TOTP obligatoire pour Organisateur et Administrateur (F18)** :
   - Dans la Fenêtre 2, se connecter avec `orga1` (`Orga@2026`) : Keycloak impose la configuration/saisie du **code TOTP à 6 chiffres** (Google Authenticator / FreeOTP) avant de délivrer le jeton JWT.

---

## 2. Création d'événement, Réservation & Temps réel anti-survente (2 min)

1. **Espace Organisateur (F1)** :
   - Depuis le compte `orga1`, montrer le tableau de bord (KPIs, jauges de remplissage) ou créer/publier un événement avec ses catégories de places (ex. *VIP 50 000 FCFA*, *Tribune 15 000 FCFA*).
2. **Sélection & Blocage 10 minutes en temps réel (F3, F4, F5, F6, F7)** :
   - Placer côte à côte la Fenêtre 1 (`client1`) et la Fenêtre 2 sur le même plan de salle.
   - Avec `client1`, sélectionner 2 places vertes (`LIBRE`) et cliquer **« Bloquer ces places (10 min) »** :
     - **Instantanément** (via **SSE** après commit SQL), les 2 places passent en **orange (`BLOQUEE`)** sur l'autre fenêtre sans rechargement !
     - Côté `client1`, le **compte à rebours `10:00`** synchronisé sur l'horloge serveur démarre.

---

## 3. Paiement Mobile Wave / Orange Money, Idempotence & Billet QR `RS256` (3 min)

1. **Initiation du paiement simulé (F8)** :
   - Sur la page de réservation de `client1`, choisir **Wave** (ou **Orange Money**), saisir `77 123 45 67` et cliquer **« Payer »**.
2. **Preuve d'idempotence du Webhook signé HMAC-SHA256 (F9, F10, Critère Section 9)** :
   - Dans l'encart du simulateur Mobile Money, cliquer sur **« 🔁 Tester l'idempotence (envoyer 2x le même webhook) »** :
     - L'interface affiche le résultat des 2 webhooks signés envoyés simultanément avec la même clé : l'un retourne **`TRAITE`** et le second **`DEJA_TRAITE`** (`0` billet en doublon) !
     - Sur le plan de salle en arrière-plan, les places passent en **gris (`VENDUE`)** en direct.
3. **Consultation du billet QR & E-mail asynchrone (F12, F13, Section 6)** :
   - Ouvrir **https://localhost/mail/** (Mailpit) : montrer l'e-mail HTML reçu de façon asynchrone par `client1@billetterie.sn` avec les QR codes intégrés.
   - Dans **« Mes billets »** côté Angular :
     - Télécharger le **QR Code PNG** (`billet-A1.png`).
     - Copier le **code JWT `RS256`** : montrer (par ex. en décodant le payload Base64) qu'il contient uniquement `jti`, `event_id`, `place_id`, `exp`, `kid` et **strictement aucune donnée personnelle**.

---

## 4. Contrôle à l'entrée (Anti-rejeu) & Remboursement avec libération (2 min)

1. **Contrôle à l'entrée — Premier scan vs Second scan (F14, F15, Critère Section 9)** :
   - Dans la Fenêtre 3 (`controleur1` / `Ctrl@2026`), utiliser soit la **caméra en direct**, soit **« 🖼️ Lire une image QR »** en sélectionnant le fichier `billet-A1.png` téléchargé à l'étape précédente (ou coller le code en **Mode secours manuel**) :
     - **1er scan** → grand bandeau vert **`✅ BILLET VALIDE — ENTRÉE AUTORISÉE`** (affiche la catégorie et la place).
     - **2e scan du même billet** → grand bandeau orange **`⚠️ DÉJÀ UTILISÉ — ENTRÉE REFUSÉE`** affichant l'heure exacte du 1er scan !
2. **Remboursement & Remise en vente immédiate (F11)** :
   - Sur un billet non scanné (ou via une demande client dans l'onglet *Remboursements*), approuver le remboursement côté Organisateur :
     - La place repasse immédiatement à **`LIBRE`** sur le plan de salle SSE.
     - Toute tentative ultérieure de scanner l'ancien QR code remboursé est rejetée en **`⛔ BILLET INVALIDE`**.
   - Cliquer sur **« ⬇ Export CSV »** côté Organisateur pour montrer l'export des ventes et statuts.

---

## 5. Audit chiffré AES-256-GCM, Administration & Test de charge k6 200 VUs (2 min)

1. **Journal d'audit & Chiffrement AES-256-GCM (F18, F19, F20)** :
   - Connecté en `admin1`, ouvrir **Administration → Journal d'audit & Sécurité** : montrer la traçabilité complète (`CONNEXION`, `PAIEMENT_CONFIRME`, `BILLET_SCANNE` accepté et refusé, `REMBOURSEMENT_APPROUVE`, `CHANGEMENT_ROLE`, `REVOCATION_SESSION`) et le badge **`🔒 Stocké chiffré AES-256-GCM`** sur les détails personnels.
   - Dans l'onglet **Utilisateurs, Rôles & MFA**, montrer l'activation automatique du TOTP lors de l'attribution d'un rôle `ORGANISATEUR` et la révocation de session en un clic.
2. **Démonstration automatisée & Test de charge k6 (200 requêtes simultanées → 0 survente)** :
   - Lancer en terminal le script complet du Jour 5 :
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File .\tests\test-audit-admin-k6-j5.ps1
     ```
   - Montrer le résumé **Grafana k6** : **200 utilisateurs virtuels simultanés** tirant sur un pool de **10 places** à travers Nginx HTTPS → **exactement 10 `HTTP 201`**, **190 `HTTP 409`**, **`0` survente** et temps de réponse **`p(95) < 500 ms`**.
