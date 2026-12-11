-- =============================================================================
-- V5 : schéma métier du jour 5 (référentiel utilisateur PII chiffrées AES-256-GCM, journal d'audit F20)
-- Compatible hibernate.ddl-auto: validate. Toutes les dates en TIMESTAMPTZ (UTC).
-- =============================================================================

CREATE TABLE utilisateur (
    keycloak_id          VARCHAR(64)  PRIMARY KEY,
    username             VARCHAR(120) NOT NULL,
    email_chiffre        TEXT,
    nom_complet_chiffre  TEXT,
    roles_snapshot       VARCHAR(120) NOT NULL,
    derniere_connexion   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_utilisateur_username ON utilisateur (username);

CREATE TABLE journal_audit (
    id               UUID         PRIMARY KEY,
    action           VARCHAR(40)  NOT NULL,
    acteur_id        VARCHAR(64),
    acteur_username  VARCHAR(120),
    cible_type       VARCHAR(40)  NOT NULL,
    cible_id         VARCHAR(100),
    resultat         VARCHAR(20)  NOT NULL CHECK (resultat IN ('SUCCES', 'REFUSE', 'ECHEC')),
    resume           VARCHAR(300) NOT NULL,
    details_chiffres TEXT,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_created_at ON journal_audit (created_at DESC);
CREATE INDEX ix_audit_action     ON journal_audit (action, created_at DESC);
CREATE INDEX ix_audit_acteur     ON journal_audit (acteur_id, created_at DESC);
