-- =============================================================================
-- V1 : schéma métier du jour 2 (événements, places, réservations)
-- Toutes les dates sont en TIMESTAMPTZ (UTC). Montants en FCFA (sans décimales).
-- =============================================================================

CREATE TABLE evenement (
    id              UUID PRIMARY KEY,
    organisateur_id VARCHAR(64)   NOT NULL,              -- "sub" Keycloak
    titre           VARCHAR(200)  NOT NULL,
    description     VARCHAR(2000),
    lieu            VARCHAR(200)  NOT NULL,
    date_debut      TIMESTAMPTZ   NOT NULL,
    statut          VARCHAR(20)   NOT NULL CHECK (statut IN ('BROUILLON', 'PUBLIE', 'ANNULE')),
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    version         BIGINT        NOT NULL DEFAULT 0
);
CREATE INDEX ix_evenement_organisateur ON evenement (organisateur_id);
CREATE INDEX ix_evenement_catalogue    ON evenement (statut, date_debut);

CREATE TABLE categorie_place (
    id              UUID PRIMARY KEY,
    evenement_id    UUID          NOT NULL REFERENCES evenement (id) ON DELETE CASCADE,
    nom             VARCHAR(100)  NOT NULL,
    prix            NUMERIC(12,0) NOT NULL CHECK (prix >= 0),
    capacite        INTEGER       NOT NULL CHECK (capacite > 0),
    places_par_rang INTEGER       NOT NULL CHECK (places_par_rang > 0),
    CONSTRAINT ux_categorie_nom UNIQUE (evenement_id, nom)
);

CREATE TABLE reservation (
    id              UUID PRIMARY KEY,
    client_id       VARCHAR(64)   NOT NULL,              -- "sub" Keycloak
    evenement_id    UUID          NOT NULL REFERENCES evenement (id),
    statut          VARCHAR(20)   NOT NULL CHECK (statut IN ('EN_ATTENTE', 'PAYEE', 'EXPIREE', 'ANNULEE')),
    montant_total   NUMERIC(12,0) NOT NULL,
    expires_at      TIMESTAMPTZ   NOT NULL,
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    version         BIGINT        NOT NULL DEFAULT 0
);
CREATE INDEX ix_reservation_client     ON reservation (client_id, created_at DESC);
-- Utilisé par la tâche d'expiration (scan des réservations en attente échues)
CREATE INDEX ix_reservation_expiration ON reservation (expires_at) WHERE statut = 'EN_ATTENTE';
-- Un client ne peut détenir qu'une seule réservation en attente par événement (anti-accaparement)
CREATE UNIQUE INDEX ux_reservation_active ON reservation (client_id, evenement_id) WHERE statut = 'EN_ATTENTE';

CREATE TABLE place (
    id              UUID PRIMARY KEY,
    categorie_id    UUID          NOT NULL REFERENCES categorie_place (id) ON DELETE CASCADE,
    evenement_id    UUID          NOT NULL REFERENCES evenement (id) ON DELETE CASCADE,
    rang            VARCHAR(5)    NOT NULL,
    numero          INTEGER       NOT NULL,
    statut          VARCHAR(20)   NOT NULL CHECK (statut IN ('LIBRE', 'BLOQUEE', 'VENDUE')),
    reservation_id  UUID          REFERENCES reservation (id),
    version         BIGINT        NOT NULL DEFAULT 0,     -- verrou optimiste JPA (@Version)
    CONSTRAINT ux_place_position UNIQUE (categorie_id, rang, numero),
    -- Invariant d'intégrité : une place libre n'appartient à personne, une place prise a un propriétaire
    CONSTRAINT ck_place_coherence CHECK (
        (statut = 'LIBRE' AND reservation_id IS NULL)
        OR (statut IN ('BLOQUEE', 'VENDUE') AND reservation_id IS NOT NULL)
    )
);
CREATE INDEX ix_place_evenement   ON place (evenement_id);
CREATE INDEX ix_place_reservation ON place (reservation_id);

-- Lignes de réservation : historique figé (place, catégorie, prix) même après libération
CREATE TABLE ligne_reservation (
    id              UUID PRIMARY KEY,
    reservation_id  UUID          NOT NULL REFERENCES reservation (id) ON DELETE CASCADE,
    place_id        UUID          NOT NULL REFERENCES place (id),
    categorie_nom   VARCHAR(100)  NOT NULL,
    rang            VARCHAR(5)    NOT NULL,
    numero          INTEGER       NOT NULL,
    prix            NUMERIC(12,0) NOT NULL
);
CREATE INDEX ix_ligne_reservation ON ligne_reservation (reservation_id);
