-- =============================================================================
-- V2 : données de démonstration (propriétaire = orga1, id fixé dans le realm Keycloak)
-- =============================================================================

INSERT INTO evenement (id, organisateur_id, titre, description, lieu, date_debut, statut) VALUES
  ('11111111-1111-4111-8111-000000000001', '0a000000-0000-4000-8000-000000000002',
   'Youssou Ndour — Grand Bal de Dakar',
   'Le roi du mbalax en live pour une soirée exceptionnelle.',
   'Dakar Arena, Diamniadio', '2027-02-14 20:00:00+00', 'PUBLIE'),
  ('11111111-1111-4111-8111-000000000002', '0a000000-0000-4000-8000-000000000002',
   'Sénégal vs Côte d''Ivoire',
   'Match amical international des Lions de la Teranga.',
   'Stade Abdoulaye Wade, Diamniadio', '2027-03-20 18:00:00+00', 'PUBLIE');

INSERT INTO categorie_place (id, evenement_id, nom, prix, capacite, places_par_rang) VALUES
  ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-000000000001', 'VIP',               50000,  40, 10),
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-000000000001', 'Tribune',           15000, 100, 20),
  ('22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-000000000001', 'Pelouse',            5000, 200, 25),
  ('22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-000000000002', 'Tribune d''honneur', 25000,  60, 15),
  ('22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-000000000002', 'Latérale',          10000, 150, 25),
  ('22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-000000000002', 'Virage',             3000, 300, 30);

-- Génération des places : rang A, B, ... Z, AA, AB ... ; numéro 1..places_par_rang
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
CROSS JOIN LATERAL generate_series(1, c.capacite) AS n;
