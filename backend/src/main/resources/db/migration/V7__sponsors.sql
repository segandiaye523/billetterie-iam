-- =============================================================================
-- V7 : sponsors / partenaires (bandeau défilant de l'accueil, page « Nos partenaires »,
--      gestion par l'administrateur). Le fichier du logo est stocké à part pour que
--      les listes ne chargent jamais de binaire.
-- =============================================================================

CREATE TABLE sponsor (
    id           UUID         PRIMARY KEY,
    nom          VARCHAR(120) NOT NULL,
    description  VARCHAR(300),
    site_web     VARCHAR(300) CHECK (site_web IS NULL OR site_web LIKE 'https://%'),
    niveau       VARCHAR(20)  NOT NULL CHECK (niveau IN ('PLATINE', 'OR', 'ARGENT', 'PARTENAIRE')),
    ordre        INTEGER      NOT NULL DEFAULT 0,
    actif        BOOLEAN      NOT NULL DEFAULT TRUE,
    date_debut   DATE,
    date_fin     DATE,
    logo_chemin  VARCHAR(300),
    logo_maj     TIMESTAMPTZ,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    version      BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT ck_sponsor_periode CHECK (date_fin IS NULL OR date_debut IS NULL OR date_fin >= date_debut)
);
CREATE INDEX ix_sponsor_affichage ON sponsor (niveau, ordre, nom);

CREATE TABLE sponsor_logo (
    sponsor_id  UUID        PRIMARY KEY REFERENCES sponsor (id) ON DELETE CASCADE,
    type_mime   VARCHAR(40) NOT NULL CHECK (type_mime IN ('image/png', 'image/jpeg', 'image/webp')),
    contenu     BYTEA       NOT NULL
);

-- Sponsors de DÉMONSTRATION : entreprises fictives, à remplacer par les vrais partenaires
-- (avec leur accord pour l'utilisation de leur nom et de leur logo).
INSERT INTO sponsor (id, nom, description, site_web, niveau, ordre, logo_chemin) VALUES
  ('33333333-3333-4333-8333-000000000001', 'Sahel Cloud',      'Hébergement souverain et cybersécurité pour les entreprises d''Afrique de l''Ouest.', NULL, 'PLATINE',    10, '/images/sponsors/sahel-cloud.png'),
  ('33333333-3333-4333-8333-000000000002', 'Cauris Banque',    'Banque digitale : comptes, paiements mobiles et financement des événements.',        NULL, 'PLATINE',    20, '/images/sponsors/cauris-banque.png'),
  ('33333333-3333-4333-8333-000000000003', 'Baobab Énergie',   'Solutions solaires pour les sites culturels et sportifs.',                           NULL, 'OR',         10, '/images/sponsors/baobab-energie.png'),
  ('33333333-3333-4333-8333-000000000004', 'Kora Assurances',  'Assurance annulation et responsabilité civile des organisateurs.',                   NULL, 'OR',         20, '/images/sponsors/kora-assurances.png'),
  ('33333333-3333-4333-8333-000000000005', 'Lumina Télécom',   'Connectivité 4G/5G et Wi-Fi haute densité dans les stades et salles.',              NULL, 'ARGENT',     10, '/images/sponsors/lumina-telecom.png'),
  ('33333333-3333-4333-8333-000000000006', 'Nexa Mobilité',    'Navettes et VTC pour rejoindre vos événements en toute sécurité.',                  NULL, 'ARGENT',     20, '/images/sponsors/nexa-mobilite.png'),
  ('33333333-3333-4333-8333-000000000007', 'Atlantika Médias', 'Radio, TV et presse en ligne : partenaire média officiel.',                          NULL, 'PARTENAIRE', 10, '/images/sponsors/atlantika-medias.png'),
  ('33333333-3333-4333-8333-000000000008', 'Daaray Academy',   'Formations certifiantes en numérique et en sécurité de l''information.',             NULL, 'PARTENAIRE', 20, '/images/sponsors/daaray-academy.png');
