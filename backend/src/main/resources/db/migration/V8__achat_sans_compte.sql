-- =============================================================================
-- V8 : achat sans compte (invité) et livraison des billets par e-mail ou WhatsApp
-- =============================================================================

-- Réservation d'un invité : pas de compte Keycloak, l'accès se fait par un jeton
-- secret dont seule l'empreinte SHA-256 est stockée.
--   jeton_acces_hash  : remis au navigateur au moment de la réservation
--   jeton_retrait_hash : généré à la confirmation du paiement, envoyé dans le lien
--                        de récupération des billets (e-mail / WhatsApp)
ALTER TABLE reservation
    ADD COLUMN invite             BOOLEAN  NOT NULL DEFAULT FALSE,
    ADD COLUMN jeton_acces_hash   VARCHAR(64),
    ADD COLUMN jeton_retrait_hash VARCHAR(64),
    ADD CONSTRAINT ck_reservation_invite_jeton
        CHECK (invite = FALSE OR jeton_acces_hash IS NOT NULL);

-- Coordonnées de livraison saisies au moment du paiement
ALTER TABLE paiement
    ADD COLUMN canal_livraison       VARCHAR(10) NOT NULL DEFAULT 'EMAIL'
        CHECK (canal_livraison IN ('EMAIL', 'WHATSAPP')),
    ADD COLUMN whatsapp_destinataire VARCHAR(16)
        CHECK (whatsapp_destinataire ~ '^\+[1-9][0-9]{7,14}$'),
    ADD COLUMN nom_acheteur          VARCHAR(80),
    ADD CONSTRAINT ck_paiement_canal_contact CHECK (
        (canal_livraison = 'EMAIL'    AND (client_email IS NOT NULL OR client_id NOT LIKE 'invite:%'))
     OR (canal_livraison = 'WHATSAPP' AND whatsapp_destinataire IS NOT NULL));

-- Messages WhatsApp émis par le simulateur (mode démo, équivalent de Mailpit pour l'e-mail)
CREATE TABLE message_whatsapp (
    id           UUID         PRIMARY KEY,
    destinataire VARCHAR(16)  NOT NULL CHECK (destinataire ~ '^\+[1-9][0-9]{7,14}$'),
    contenu      TEXT         NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL
);
CREATE INDEX ix_message_whatsapp_destinataire ON message_whatsapp (destinataire, created_at DESC);
