-- =============================================================================
-- V3 : schéma métier du jour 3 (paiements Mobile Money, idempotence webhook, billets QR signés)
-- Compatible hibernate.ddl-auto: validate. Toutes les dates en TIMESTAMPTZ (UTC).
-- =============================================================================

CREATE TABLE paiement (
    id                UUID          PRIMARY KEY,
    reservation_id    UUID          NOT NULL REFERENCES reservation (id),
    client_id         VARCHAR(64)   NOT NULL,
    client_email      VARCHAR(254),
    operateur         VARCHAR(20)   NOT NULL CHECK (operateur IN ('WAVE', 'ORANGE_MONEY')),
    telephone_masque  VARCHAR(30)   NOT NULL,
    montant           NUMERIC(12,0) NOT NULL CHECK (montant >= 0),
    statut            VARCHAR(20)   NOT NULL CHECK (statut IN ('INITIE', 'SUCCES', 'ECHEC', 'REMBOURSE')),
    reference_externe VARCHAR(80)   NOT NULL UNIQUE,
    idempotency_key   VARCHAR(100)  UNIQUE,
    created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    confirmed_at      TIMESTAMPTZ,
    version           BIGINT        NOT NULL DEFAULT 0
);
CREATE INDEX ix_paiement_reservation ON paiement (reservation_id);
CREATE INDEX ix_paiement_client      ON paiement (client_id, created_at DESC);

CREATE TABLE webhook_event (
    idempotency_key VARCHAR(100) PRIMARY KEY,
    paiement_id     UUID         REFERENCES paiement (id),
    statut_resultat VARCHAR(30)  NOT NULL,
    processed_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE billet (
    id             UUID          PRIMARY KEY,
    jti            UUID          NOT NULL UNIQUE,
    reservation_id UUID          NOT NULL REFERENCES reservation (id),
    evenement_id   UUID          NOT NULL REFERENCES evenement (id),
    place_id       UUID          NOT NULL REFERENCES place (id),
    client_id      VARCHAR(64)   NOT NULL,
    categorie_nom  VARCHAR(100)  NOT NULL,
    rang           VARCHAR(5)    NOT NULL,
    numero         INTEGER       NOT NULL,
    prix           NUMERIC(12,0) NOT NULL,
    jwt_token      TEXT          NOT NULL,
    jwt_hash       VARCHAR(64)   NOT NULL,
    key_id         VARCHAR(40)   NOT NULL,
    statut         VARCHAR(20)   NOT NULL CHECK (statut IN ('VALIDE', 'UTILISE', 'REMBOURSE', 'ANNULE')),
    expires_at     TIMESTAMPTZ   NOT NULL,
    created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
    date_scan      TIMESTAMPTZ,
    controleur_id  VARCHAR(64)
);
CREATE INDEX ix_billet_client      ON billet (client_id, created_at DESC);
CREATE INDEX ix_billet_reservation ON billet (reservation_id);
-- Garantit en base qu'une même place ne peut jamais avoir plus d'un billet actif
CREATE UNIQUE INDEX ux_billet_place_actif ON billet (place_id) WHERE statut IN ('VALIDE', 'UTILISE');
