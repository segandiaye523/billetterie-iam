-- =============================================================================
-- V4 : schéma métier du jour 4 (contrôle d'accès anti-rejeu, demandes de remboursement)
-- Compatible hibernate.ddl-auto: validate. Toutes les dates en TIMESTAMPTZ (UTC).
-- =============================================================================

CREATE TABLE demande_remboursement (
    id                       UUID          PRIMARY KEY,
    reservation_id           UUID          NOT NULL REFERENCES reservation (id),
    evenement_id             UUID          NOT NULL REFERENCES evenement (id),
    client_id                VARCHAR(64)   NOT NULL,
    montant                  NUMERIC(12,0) NOT NULL CHECK (montant >= 0),
    motif                    VARCHAR(500)  NOT NULL,
    statut                   VARCHAR(20)   NOT NULL CHECK (statut IN ('EN_ATTENTE', 'APPROUVEE', 'REFUSEE')),
    commentaire_organisateur VARCHAR(500),
    traite_par               VARCHAR(64),
    created_at               TIMESTAMPTZ   NOT NULL DEFAULT now(),
    processed_at             TIMESTAMPTZ,
    version                  BIGINT        NOT NULL DEFAULT 0
);
CREATE INDEX ix_remboursement_client    ON demande_remboursement (client_id, created_at DESC);
CREATE INDEX ix_remboursement_evenement ON demande_remboursement (evenement_id, statut, created_at DESC);
CREATE UNIQUE INDEX ux_remboursement_en_attente ON demande_remboursement (reservation_id) WHERE statut = 'EN_ATTENTE';

CREATE TABLE historique_scan (
    id            UUID         PRIMARY KEY,
    controleur_id VARCHAR(64)  NOT NULL,
    billet_id     UUID         REFERENCES billet (id),
    jti           UUID,
    evenement_id  UUID,
    resultat      VARCHAR(20)  NOT NULL CHECK (resultat IN ('VALIDE', 'DEJA_UTILISE', 'INVALIDE', 'EXPIRE')),
    message       VARCHAR(250) NOT NULL,
    mode_saisie   VARCHAR(20)  NOT NULL CHECK (mode_saisie IN ('CAMERA', 'MANUEL')),
    scanned_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_scan_controleur ON historique_scan (controleur_id, scanned_at DESC);
CREATE INDEX ix_scan_evenement  ON historique_scan (evenement_id, scanned_at DESC);

CREATE INDEX ix_billet_evenement ON billet (evenement_id, created_at DESC);
