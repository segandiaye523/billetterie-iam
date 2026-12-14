-- =============================================================================
-- V6 : Support multi-événements (type_evenement + image_url) et Dîner de Gala TDSI
-- =============================================================================

ALTER TABLE evenement
    ADD COLUMN type_evenement VARCHAR(30) NOT NULL DEFAULT 'AUTRE'
        CHECK (type_evenement IN ('GALA', 'CONFERENCE', 'CONCERT', 'SPORT', 'FESTIVAL', 'SPECTACLE', 'AUTRE')),
    ADD COLUMN image_url TEXT;

-- Enrichissement des événements existants avec leur catégorie et leur visuel local
UPDATE evenement
SET type_evenement = 'CONCERT',
    image_url = '/images/evenements/concert-dakar.jpg'
WHERE id = '11111111-1111-4111-8111-000000000001';

UPDATE evenement
SET type_evenement = 'SPORT',
    image_url = '/images/evenements/sport-diamniadio.jpg'
WHERE id = '11111111-1111-4111-8111-000000000002';

-- Nouvel événement officiel : Dîner de Gala TDSI (Transmission de Données et Sécurité de l'Information)
INSERT INTO evenement (id, organisateur_id, titre, description, lieu, date_debut, statut, type_evenement, image_url)
VALUES (
    '11111111-1111-4111-8111-000000000003',
    '0a000000-0000-4000-8000-000000000002',
    'Dîner de Gala TDSI — Transmission de Données & Sécurité de l''Information',
    'Soirée annuelle de prestige réunissant étudiants, enseignants-chercheurs, alumni et experts en cybersécurité & cryptographie de la TDSI (UCAD). Dîner gastronomique, remise des distinctions d''excellence, réseautage avec les partenaires du numérique et panel d''honneur.',
    'Grand Salon Teranga — King Fahd Palace, Dakar',
    '2027-01-30 20:00:00+00',
    'PUBLIE',
    'GALA',
    '/images/evenements/gala-tdsi.jpg'
);

INSERT INTO categorie_place (id, evenement_id, nom, prix, capacite, places_par_rang) VALUES
    ('22222222-2222-4222-8222-000000000007', '11111111-1111-4111-8111-000000000003', 'Table d''Honneur & Partenaires Cyber', 35000, 30, 10),
    ('22222222-2222-4222-8222-000000000008', '11111111-1111-4111-8111-000000000003', 'Table Alumni & Professionnels',        20000, 60, 12),
    ('22222222-2222-4222-8222-000000000009', '11111111-1111-4111-8111-000000000003', 'Pass Étudiant TDSI',                   10000, 90, 15);

-- Génération automatique des places numérotées pour les 3 catégories du Gala TDSI
INSERT INTO place (id, categorie_id, evenement_id, rang, numero, statut)
SELECT gen_random_uuid(),
       c.id,
       c.evenement_id,
       CASE WHEN (n - 1) / c.places_par_rang < 26
            THEN chr(65 + (n - 1) / c.places_par_rang)
            ELSE chr(64 + ((n - 1) / c.places_par_rang) / 26) || chr(65 + ((n - 1) / c.places_par_rang) % 26)
       END,
       (n - 1) % c.places_par_rang + 1,
       'LIBRE'
FROM categorie_place c
CROSS JOIN LATERAL generate_series(1, c.capacite) AS n
WHERE c.evenement_id = '11111111-1111-4111-8111-000000000003';
