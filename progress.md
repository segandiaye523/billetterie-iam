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

---

## 2. Comment revenir en arrière sur la première interface (`v1`)

> [!IMPORTANT]
> Les versions `v2` et `v3` ajoutent les migrations Flyway `V6__visuels_types_et_gala_tdsi.sql` et `V7__sponsors.sql` dans PostgreSQL. Si vous revenez au code `v1`, réinitialisez le volume de base de données de démo (`docker compose down -v`) : sinon Flyway refuse de démarrer car la base contient des migrations (`V6`, `V7`) que le code `v1` ne connaît pas. Attention, `down -v` efface les données de démo (réservations, sponsors ajoutés…).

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

Pour revenir ensuite à la **dernière version (`v2` + `v3` sponsors)** :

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

# 3. Mettre à jour votre dépôt GitHub (la v2/v3 y a été poussée)
git push --force-with-lease origin main
```

> Même après l'option B, la `v2`/`v3` n'est pas perdue : le tag **`ui-v3-sponsors`** la conserve. `git reset --hard ui-v3-sponsors` la restaure.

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
