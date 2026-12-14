# Suivi d'évolution & Guide de retour arrière (`progress.md`)

Ce document trace les versions de l'interface et du schéma de données de **Billetterie sécurisée avec IAM**, et vous permet de **revenir à la première interface (`v1`) en une commande** si vous souhaitez annuler la refonte visuelle (`v2`) et l'espace sponsors (`v3`).

> **Point de retour garanti :** le tag Git **`ui-v1-originale`** (commit `e133e1a`) est publié sur GitHub. Il pointe toujours sur la version initiale du projet, quelles que soient les évolutions poussées ensuite sur `main`.

---

## 1. Historique des états du projet

| Version | Référence Git | Interface & Fonctionnalités | Schéma Flyway |
| :--- | :--- | :--- | :--- |
| **`v1` — Interface originale (MVP J1–J5)** | Commit `e133e1a` / Tag **`ui-v1-originale`** | Interface minimaliste d'origine (cartes blanches sans photos, 2 événements de démo : Concert & Match). | `V1` à `V5` |
| **`v2` — Interface Pro Multi-Événements** | Branche `main` (après `e133e1a`) | Interface professionnelle pour **tous types d'événements** (Galas & Soirées, Conférences & Tech, Concerts, Sport, Festivals & Culture, Théâtre…), photos d'événements/artistes (galerie locale + upload PC compatible CSP stricte), billet électronique style « Wallet Pass », et ajout de l'événement **Dîner de Gala TDSI (Transmission de Données et Sécurité de l'Information)**. | `V1` à `V6` (`V6__visuels_types_et_gala_tdsi.sql`) |
| **`v3` — Sponsors & partenaires** | Branche `main` / Tag **`ui-v3-sponsors`** (livrée dans le même commit que la `v2`) | Le Dîner de Gala n'est plus épinglé en haut de l'accueil : bloc d'accueil « Billetterie officielle » + **bandeau défilant des sponsors**. Nouvelle page publique **`/partenaires`** (sponsors groupés par niveau, appel « Devenez partenaire »). Nouvel onglet **Administration → Sponsors & partenaires** (ajout, modification, logo, ordre, masquage, dates, suppression), chaque action tracée dans le journal d'audit. | `V1` à `V7` (`V7__sponsors.sql`) |
| **`v4` — Achat sans compte (WhatsApp / e-mail)** | Branche `main` / Tag **`ui-v4-achat-sans-compte`** | Le client achète **sans créer de compte** : il choisit ses places, indique où recevoir ses billets (**numéro WhatsApp** ou **adresse e-mail**), paie par Wave / Orange Money et reçoit ses billets QR avec un lien personnel sécurisé. Simulateur WhatsApp de démo sur **`/simulateur-whatsapp`**. | `V1` à `V8` (`V8__achat_sans_compte.sql`) |

---

## 2. Comment revenir en arrière sur la première interface (`v1`)

> [!IMPORTANT]
> Les versions `v2`, `v3` et `v4` ajoutent les migrations Flyway `V6__visuels_types_et_gala_tdsi.sql`, `V7__sponsors.sql` et `V8__achat_sans_compte.sql` dans PostgreSQL. Si vous revenez à une version antérieure (`v1`, ou `v3` avec le tag `ui-v3-sponsors`), réinitialisez le volume de base de données de démo (`docker compose down -v`) : sinon Flyway refuse de démarrer car la base contient des migrations que ce code ne connaît pas. Attention, `down -v` efface les données de démo (réservations, sponsors ajoutés…).

### Option A — Tester ou restaurer temporairement la 1re interface (sans perdre la `v2`)

Depuis le terminal d'IntelliJ IDEA (à la racine du projet `billetterie-iam`) :

```powershell
# 0. (Sur un autre PC ou un clone récent) récupérer les tags publiés sur GitHub
git fetch --tags

# 1. Basculer le code sur le point de sauvegarde de la première interface
git checkout ui-v1-originale

# 2. Réinitialiser les conteneurs et reconstruire la 1re interface
docker compose down -v
docker compose up -d --build
```

Pour revenir ensuite à la **dernière version (`v2` à `v4`)** :

```powershell
git checkout main
docker compose down -v
docker compose up -d --build
```

### Option B — Annuler définitivement la `v2` et la `v3` sur `main` (remettre `main` exactement à l'état `v1`)

Si vous décidez définitivement de garder uniquement la première interface :

```powershell
# 1. Remettre la branche main sur le tag ui-v1-originale
git checkout main
git reset --hard ui-v1-originale

# 2. Relancer les conteneurs propres avec la base V1..V5 d'origine
docker compose down -v
docker compose up -d --build

# 3. Mettre à jour votre dépôt GitHub (les versions v2 à v4 y ont été poussées)
git push --force-with-lease origin main
```

> Même après l'option B, rien n'est perdu : le tag **`ui-v4-achat-sans-compte`** conserve la dernière version (`git reset --hard ui-v4-achat-sans-compte`), et **`ui-v3-sponsors`** la version d'avant l'achat sans compte.

### Option C — Récupérer la version initiale dans un dossier séparé (sans toucher à votre copie de travail)

```powershell
git worktree add ..\billetterie-iam-v1 ui-v1-originale
# … le projet v1 est dans ..\billetterie-iam-v1 ; pour le supprimer ensuite :
git worktree remove ..\billetterie-iam-v1
```

> Ne lancez pas les deux versions en même temps avec `docker compose` : elles utilisent les mêmes ports.

---

## 3. Détail des changements introduits par la `v2`

1. **Positionnement Multi-Événements** :
   - Prise en charge explicite de toutes les catégories d'événements : `GALA` (*Gala & Soirée*), `CONFERENCE` (*Conférence & Académique*), `CONCERT` (*Concert & Musique*), `SPORT` (*Sport*), `FESTIVAL` (*Festival & Culture*), `SPECTACLE` (*Spectacle & Arts*), `AUTRE` (*Autre événement*).
   - Filtrage rapide par catégorie, recherche textuelle, lieu et date sur le catalogue public.
2. **Photos & Visuels 100 % conformes CSP (`img-src 'self' data: blob:`)** :
   - Visuels locaux optimisés servis par Nginx sous `/images/evenements/*` + possibilité pour l'organisateur de choisir un visuel de la galerie ou d'importer une affiche/photo depuis son ordinateur (redimensionnée automatiquement côté navigateur en JPEG `data:image/jpeg;base64,...`).
3. **Nouvel événement publié par défaut** :
   - **Dîner de Gala TDSI — Transmission de Données et Sécurité de l'Information** (Grand Salon Teranga — King Fahd Palace, Dakar), avec catégories *Table Prestige Cyber & Partenaires*, *Table Alumni & Professionnels* et *Place Étudiant TDSI*.
4. **Design modernisé** :
   - Bannière Hero dynamique mettant en avant les événements à l'affiche, cartes enrichies avec photo + badge de catégorie + jauge de disponibilité, fiche plan de salle avec en-tête immersif, et billets QR au format « Pass Événement » avec visuel intégré.

---

## 4. Détail des changements introduits par la `v3` (sponsors & partenaires)

1. **Page d'accueil** : le Dîner de Gala n'est plus épinglé (il reste dans le catalogue). À la place, un bloc d'accueil avec trois garanties (0 survente, billet QR, 10 min pour payer) et la ligne **« Ils nous accompagnent »** : logos en défilement continu, pause au survol, animation coupée si l'utilisateur a demandé à réduire les animations.
2. **Page publique `/partenaires`** (menu + pied de page) : sponsors groupés par niveau (Platine, Or, Argent, Partenaires officiels), carte logo + description + lien vers le site, encadré « Devenez partenaire ».
3. **Administration → Sponsors & partenaires** (rôle `ADMIN` uniquement) : compteurs, aperçu du bandeau, ajout/modification (nom, niveau, site `https://`, description, dates de début et de fin, logo PNG/JPEG/WebP ≤ 512 Ko), ordre ▲▼ au sein d'un niveau, masquer/afficher, suppression avec confirmation.
4. **Sécurité** : API publique en lecture seule (`GET /api/sponsors`), API d'administration `/api/admin/sponsors` réservée à `ADMIN`, contrôle du vrai contenu des logos (un SVG ou un fichier déguisé est refusé), actions tracées dans le journal d'audit (`SPONSOR_CREE`, `SPONSOR_MODIFIE`, `SPONSOR_SUPPRIME`).
5. **Données de démo** : les 8 sponsors (Sahel Cloud, Cauris Banque, Baobab Énergie, Kora Assurances, Lumina Télécom, Nexa Mobilité, Atlantika Médias, Daaray Academy) et leurs logos sont **fictifs**. L'adresse `partenariats@billetterie.sn` de la page Partenaires est également fictive (`frontend/src/app/features/public/partenaires.component.ts`).

---

## 5. Détail des changements introduits par la `v4` (achat sans compte)

1. **Parcours d'achat sans compte** : sur le plan de salle, le visiteur clique sur **« Acheter mes billets »** (aucune connexion demandée). Page **`/commande/{id}`** : compte à rebours de 10 min, choix de la livraison (**WhatsApp** → numéro, **e-mail** → adresse, nom facultatif), paiement Wave / Orange Money (case « même numéro que WhatsApp »), puis affichage et téléchargement des billets QR.
2. **Livraison des billets** :
   - par **e-mail** : QR codes intégrés + bouton « Retrouver mes billets en ligne » ;
   - par **WhatsApp** : message avec l'événement, les places et un lien personnel vers les billets. En démo, les messages arrivent dans le **simulateur `/simulateur-whatsapp`** (équivalent de Mailpit). Un envoi réel nécessite un compte WhatsApp Business (Meta Cloud API ou Twilio) et un modèle de message validé (`WHATSAPP_MODE`, `WhatsAppService`).
3. **Sécurité** :
   - accès à une commande par **jeton secret de 256 bits** (en-tête `X-Jeton-Commande`), seule son empreinte SHA-256 est stockée ; sans le bon jeton, la commande est « introuvable » (404) ;
   - le lien reçu après paiement contient un second jeton (« de retrait ») placé après `#` : il n'apparaît pas dans les journaux du serveur et est effacé de la barre d'adresse à l'ouverture ;
   - **limite anti-robots** : débit limité par Nginx sur `/api/invite/reservations` et **10 réservations sans compte par heure et par adresse IP** (`INVITE_RESERVATIONS_PAR_HEURE`) ;
   - numéro WhatsApp normalisé au format international, e-mail et nom contrôlés, coordonnées masquées à l'écran, paiement tracé dans le journal d'audit (détails chiffrés).
4. **Inchangé** : anti-survente, webhook HMAC, idempotence et billets signés RS256 sont les mêmes que pour les clients connectés. Les clients qui ont déjà un compte peuvent toujours se connecter.
5. **Limite connue** : un acheteur sans compte ne peut pas encore demander lui-même un remboursement.
