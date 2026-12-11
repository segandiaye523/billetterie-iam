// =============================================================================
// Test de charge officiel Grafana k6 — Billetterie sécurisée avec IAM (Jour 5)
//
// Validation des exigences du cahier des charges :
//   - Section 9 (Critères de validation) :
//       « Test de charge : 200 requêtes simultanées sur les mêmes places, zéro survente. »
//   - Section 4 (Performance) :
//       « Réservation en moins de 500 ms pour 100 utilisateurs simultanés »
//       -> Validé ici sous choc concurrent pur de 200 VUs simultanés (p95 < 500 ms)
//          à travers toute la chaîne HTTPS Nginx -> Spring Boot -> Redis Lock -> PostgreSQL @Version.
//
// Exécution type sur le réseau Docker interne :
//   docker run --rm -i --network billetterie-iam_backend \
//     -v "${PWD}/tests/k6:/scripts" \
//     -e BASE_URL=https://nginx \
//     -e EVENT_ID=<uuid> \
//     -e TARGET_PLACE_IDS=<uuid1,uuid2,...> \
//     grafana/k6:latest run /scripts/reservation-load-test.js
// =============================================================================

import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter, Gauge, Trend } from 'k6/metrics';

// -----------------------------------------------------------------------------
// Paramètres configurables par variables d'environnement
// -----------------------------------------------------------------------------
const BASE_URL = (__ENV.BASE_URL || 'https://nginx').replace(/\/+$/, '');
const PUBLIC_HOST = __ENV.PUBLIC_HOST || 'localhost';
const KEYCLOAK_REALM = __ENV.KEYCLOAK_REALM || 'billetterie';
const KEYCLOAK_CLIENT_ID = __ENV.KEYCLOAK_CLIENT_ID || 'billetterie-tests';
const LOAD_USER_PREFIX = __ENV.LOAD_USER_PREFIX || 'loaduser';
const LOAD_USER_PASSWORD = __ENV.LOAD_USER_PASSWORD || 'Password@2026';
const VUS_COUNT = parseInt(__ENV.VUS || '200', 10);
const TOKEN_BATCH_SIZE = parseInt(__ENV.TOKEN_BATCH_SIZE || '25', 10);
const SUMMARY_OUTPUT_PATH = __ENV.SUMMARY_OUTPUT_PATH || '/scripts/k6-summary.json';

// -----------------------------------------------------------------------------
// Métriques personnalisées k6
// -----------------------------------------------------------------------------
const reservationsAcceptees201 = new Counter('reservations_acceptees_201');
const conflitsPropres409 = new Counter('conflits_propres_409');
const erreursInattendues = new Counter('erreurs_inattendues');
const placesVenduesExactes = new Gauge('places_vendues_exactes');
const dureeReservationRush = new Trend('duree_reservation_rush', true);

// -----------------------------------------------------------------------------
// Configuration du scénario de choc concurrent pur (200 VUs simultanés)
// -----------------------------------------------------------------------------
export const options = {
  insecureSkipTLSVerify: true,
  setupTimeout: '180s',
  teardownTimeout: '60s',
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(50)', 'p(90)', 'p(95)', 'p(99)'],
  scenarios: {
    rush_200_vus: {
      executor: 'per-vu-iterations',
      vus: VUS_COUNT,
      iterations: 1,
      maxDuration: '30s',
    },
  },
  thresholds: {
    'http_req_duration{scenario:rush_200_vus}': ['p(95)<500'],
    'erreurs_inattendues': ['count==0'],
    'places_vendues_exactes': ['value==1'],
  },
};

// -----------------------------------------------------------------------------
// Helpers internes
// -----------------------------------------------------------------------------
function parseTargetPlaceIds(raw) {
  if (!raw || !raw.trim()) {
    return [];
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      throw new Error('TARGET_PLACE_IDS JSON invalide : tableau attendu.');
    }
    return parsed.map((id) => String(id).trim()).filter((id) => id.length > 0);
  }
  return trimmed
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
}

function buildTokenRequest(tokenUrl, username) {
  const formBody =
    'grant_type=password' +
    `&client_id=${encodeURIComponent(KEYCLOAK_CLIENT_ID)}` +
    `&username=${encodeURIComponent(username)}` +
    `&password=${encodeURIComponent(LOAD_USER_PASSWORD)}`;

  return {
    method: 'POST',
    url: tokenUrl,
    body: formBody,
    params: {
      headers: {
        Host: PUBLIC_HOST,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      tags: { name: 'POST /auth/token (setup)' },
    },
  };
}

function fetchAllUserTokens(count) {
  const tokenUrl = `${BASE_URL}/auth/realms/${KEYCLOAK_REALM}/protocol/openid-connect/token`;
  const tokens = new Array(count);

  for (let start = 0; start < count; start += TOKEN_BATCH_SIZE) {
    const end = Math.min(start + TOKEN_BATCH_SIZE, count);
    const batchRequests = [];

    for (let idx = start; idx < end; idx += 1) {
      const username = `${LOAD_USER_PREFIX}${idx + 1}`;
      batchRequests.push(buildTokenRequest(tokenUrl, username));
    }

    const responses = http.batch(batchRequests);

    for (let offset = 0; offset < responses.length; offset += 1) {
      const globalIdx = start + offset;
      const username = `${LOAD_USER_PREFIX}${globalIdx + 1}`;
      let resp = responses[offset];

      // Tolérance à un éventuel pic transitoire lors de la génération massive de tokens
      if (resp.status !== 200) {
        const retryReq = buildTokenRequest(tokenUrl, username);
        resp = http.post(retryReq.url, retryReq.body, retryReq.params);
      }

      if (resp.status !== 200) {
        throw new Error(
          `Échec d'obtention du token OIDC pour ${username} (HTTP ${resp.status}) : ${resp.body}`
        );
      }

      let bodyObj;
      try {
        bodyObj = resp.json();
      } catch (e) {
        throw new Error(`Réponse JSON OIDC invalide pour ${username} : ${resp.body}`);
      }

      if (!bodyObj || !bodyObj.access_token) {
        throw new Error(`access_token manquant pour ${username} : ${resp.body}`);
      }
      tokens[globalIdx] = bodyObj.access_token;
    }
  }

  return tokens;
}

// -----------------------------------------------------------------------------
// Phase 1 : setup() — vérification des 10 places libres + obtention des 200 JWT OIDC
// -----------------------------------------------------------------------------
export function setup() {
  const eventId = (__ENV.EVENT_ID || '').trim();
  if (!eventId) {
    throw new Error("La variable d'environnement EVENT_ID est obligatoire.");
  }

  // Lecture initiale du plan de salle via Nginx HTTPS (Host: localhost)
  const placesUrl = `${BASE_URL}/api/evenements/${eventId}/places`;
  const placesResp = http.get(placesUrl, {
    headers: { Host: PUBLIC_HOST },
    tags: { name: 'GET /api/evenements/{id}/places (setup)' },
  });

  if (placesResp.status !== 200) {
    throw new Error(
      `Impossible de lire les places de l'événement ${eventId} (HTTP ${placesResp.status}) : ${placesResp.body}`
    );
  }

  const allPlaces = placesResp.json();
  if (!Array.isArray(allPlaces) || allPlaces.length === 0) {
    throw new Error(`Aucune place retournée pour l'événement ${eventId}.`);
  }

  let targetPlaces = parseTargetPlaceIds(__ENV.TARGET_PLACE_IDS);
  if (targetPlaces.length === 0) {
    targetPlaces = allPlaces
      .filter((p) => p.statut === 'LIBRE')
      .slice(0, 10)
      .map((p) => String(p.id));
  }

  if (targetPlaces.length === 0) {
    throw new Error(`Aucune place LIBRE disponible sur l'événement ${eventId}.`);
  }

  // Vérifier que toutes les places ciblées existent et sont bien à l'état LIBRE avant le tir
  const placeById = {};
  for (let i = 0; i < allPlaces.length; i += 1) {
    placeById[String(allPlaces[i].id)] = allPlaces[i];
  }
  for (let i = 0; i < targetPlaces.length; i += 1) {
    const pid = targetPlaces[i];
    const found = placeById[pid];
    if (!found) {
      throw new Error(`Place cible ${pid} introuvable dans l'événement ${eventId}.`);
    }
    if (found.statut !== 'LIBRE') {
      throw new Error(
        `Place cible ${pid} (${found.rang}${found.numero}) n'est pas LIBRE avant le test (statut=${found.statut}).`
      );
    }
  }

  console.log(
    `[setup] Obtention de ${VUS_COUNT} tokens OIDC distincts (${LOAD_USER_PREFIX}1..${LOAD_USER_PREFIX}${VUS_COUNT}) par lots de ${TOKEN_BATCH_SIZE} via ${BASE_URL} (Host: ${PUBLIC_HOST})...`
  );
  const t0 = Date.now();
  const tokens = fetchAllUserTokens(VUS_COUNT);
  const tokenElapsedMs = Date.now() - t0;
  console.log(
    `[setup] ${tokens.length} tokens OIDC obtenus en ${tokenElapsedMs} ms. Préchauffage JWKS de l'API...`
  );

  // Appel unique en lecture seule sur /api/me pour préchauffer le cache JWKS RS256 du Resource Server
  // avant l'impact simultané des 200 VUs (ne touche aucune place ni verrou).
  const warmupResp = http.get(`${BASE_URL}/api/me`, {
    headers: {
      Host: PUBLIC_HOST,
      Authorization: `Bearer ${tokens[0]}`,
    },
    tags: { name: 'GET /api/me (warmup)' },
  });
  if (warmupResp.status !== 200) {
    throw new Error(
      `Échec du préchauffage OIDC sur GET /api/me (HTTP ${warmupResp.status}) : ${warmupResp.body}`
    );
  }

  // Préchauffage JIT JVM (1 réservation + annulation immédiate + scripts Lua Redis + pool Tomcat)
  const warmRes = http.post(
    `${BASE_URL}/api/reservations`,
    JSON.stringify({ evenementId: eventId, placeIds: [targetPlaces[0]] }),
    {
      headers: {
        Host: PUBLIC_HOST,
        Authorization: `Bearer ${tokens[0]}`,
        'Content-Type': 'application/json',
      },
      tags: { name: 'POST /api/reservations (warmup)' },
    }
  );
  if (warmRes.status === 201) {
    const warmId = warmRes.json().id;
    // Teste aussi 1 rejet rapide 409 pour précompiler GlobalExceptionHandler
    http.post(
      `${BASE_URL}/api/reservations`,
      JSON.stringify({ evenementId: eventId, placeIds: [targetPlaces[0]] }),
      {
        headers: {
          Host: PUBLIC_HOST,
          Authorization: `Bearer ${tokens[1]}`,
          'Content-Type': 'application/json',
        },
        tags: { name: 'POST /api/reservations (warmup-409)' },
      }
    );
    const delWarm = http.del(`${BASE_URL}/api/reservations/${warmId}`, null, {
      headers: { Host: PUBLIC_HOST, Authorization: `Bearer ${tokens[0]}` },
      tags: { name: 'DELETE /api/reservations/{id} (warmup)' },
    });
    if (delWarm.status !== 204) {
      throw new Error(`Échec libération place de warmup (HTTP ${delWarm.status})`);
    }
  }

  console.log(
    `[setup] Prêt : ${VUS_COUNT} acheteurs simultanés vont cibler ${targetPlaces.length} places libres (${Math.round(
      VUS_COUNT / targetPlaces.length
    )} acheteurs/place en parallèle).`
  );

  return {
    eventId,
    targetPlaces,
    tokens,
  };
}

// -----------------------------------------------------------------------------
// Phase 2 : default(data) — tir simultané des 200 réservations concurrentes
// -----------------------------------------------------------------------------
export default function (data) {
  const vuId = exec.vu.idInTest; // 1 .. VUS_COUNT
  const vuIndex = vuId - 1;
  const token = data.tokens[vuIndex];
  const placeId = data.targetPlaces[vuIndex % data.targetPlaces.length];

  const payload = JSON.stringify({
    evenementId: data.eventId,
    placeIds: [placeId],
  });

  const res = http.post(`${BASE_URL}/api/reservations`, payload, {
    headers: {
      Host: PUBLIC_HOST,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    tags: { name: 'POST /api/reservations' },
  });

  dureeReservationRush.add(res.timings.duration);

  if (res.status === 201) {
    reservationsAcceptees201.add(1);
    conflitsPropres409.add(0);
    erreursInattendues.add(0);
  } else if (res.status === 409) {
    reservationsAcceptees201.add(0);
    conflitsPropres409.add(1);
    erreursInattendues.add(0);
  } else {
    reservationsAcceptees201.add(0);
    conflitsPropres409.add(0);
    erreursInattendues.add(1);
    console.error(
      `[VU #${vuId}] Statut HTTP inattendu ${res.status} sur place ${placeId} : ${res.body}`
    );
  }

  check(res, {
    'HTTP 201 (réservation créée) ou HTTP 409 (conflit propre sans 5xx/429)': (r) =>
      r.status === 201 || r.status === 409,
  });
}

// -----------------------------------------------------------------------------
// Phase 3 : teardown(data) — vérification de l'état final des places ciblées
// -----------------------------------------------------------------------------
export function teardown(data) {
  const placesUrl = `${BASE_URL}/api/evenements/${data.eventId}/places`;
  const placesResp = http.get(placesUrl, {
    headers: { Host: PUBLIC_HOST },
    tags: { name: 'GET /api/evenements/{id}/places (teardown)' },
  });

  if (placesResp.status !== 200) {
    console.error(
      `[teardown] Échec de lecture du plan de salle final (HTTP ${placesResp.status}) : ${placesResp.body}`
    );
    placesVenduesExactes.add(0);
    return;
  }

  const finalPlaces = placesResp.json();
  const targetSet = {};
  for (let i = 0; i < data.targetPlaces.length; i += 1) {
    targetSet[String(data.targetPlaces[i])] = true;
  }

  let bloqueesOuVendues = 0;
  let encoreLibres = 0;
  for (let i = 0; i < finalPlaces.length; i += 1) {
    const p = finalPlaces[i];
    if (targetSet[String(p.id)]) {
      if (p.statut === 'BLOQUEE' || p.statut === 'VENDUE') {
        bloqueesOuVendues += 1;
      } else if (p.statut === 'LIBRE') {
        encoreLibres += 1;
      }
    }
  }

  const attendu = Math.min(data.targetPlaces.length, VUS_COUNT);
  const allocationExacte = bloqueesOuVendues === attendu && encoreLibres === data.targetPlaces.length - attendu;

  placesVenduesExactes.add(allocationExacte ? 1 : 0);

  console.log(
    `[teardown] Places ciblées=${data.targetPlaces.length} | Attribuées (BLOQUEE)=${bloqueesOuVendues} | Restées LIBRE=${encoreLibres} | Verdict exactitude=${
      allocationExacte ? 'OK (1)' : 'ECHEC (0)'
    }`
  );
}

// -----------------------------------------------------------------------------
// Phase 4 : handleSummary(data) — export JSON + rapport synthétique lisible
// -----------------------------------------------------------------------------
function lireValeurMetrique(data, nomMetrique, cle, defaut = 0) {
  if (
    data &&
    data.metrics &&
    data.metrics[nomMetrique] &&
    data.metrics[nomMetrique].values &&
    typeof data.metrics[nomMetrique].values[cle] === 'number'
  ) {
    return data.metrics[nomMetrique].values[cle];
  }
  return defaut;
}

function fmtMs(val) {
  return `${Number(val || 0).toFixed(2)} ms`;
}

export function handleSummary(data) {
  const nb201 = lireValeurMetrique(data, 'reservations_acceptees_201', 'count', 0);
  const nb409 = lireValeurMetrique(data, 'conflits_propres_409', 'count', 0);
  const nbErr = lireValeurMetrique(data, 'erreurs_inattendues', 'count', 0);
  const exactGauge = lireValeurMetrique(data, 'places_vendues_exactes', 'value', 0);

  const metricLatence =
    data.metrics && data.metrics['http_req_duration{scenario:rush_200_vus}']
      ? 'http_req_duration{scenario:rush_200_vus}'
      : 'duree_reservation_rush';

  const latMin = lireValeurMetrique(data, metricLatence, 'min', 0);
  const latAvg = lireValeurMetrique(data, metricLatence, 'avg', 0);
  const latP50 =
    lireValeurMetrique(data, metricLatence, 'p(50)', 0) ||
    lireValeurMetrique(data, metricLatence, 'med', 0);
  const latP90 = lireValeurMetrique(data, metricLatence, 'p(90)', 0);
  const latP95 = lireValeurMetrique(data, metricLatence, 'p(95)', 0);
  const latP99 = lireValeurMetrique(data, metricLatence, 'p(99)', 0);
  const latMax = lireValeurMetrique(data, metricLatence, 'max', 0);

  const dureeTotaleMs =
    data && data.state && typeof data.state.testRunDurationMs === 'number'
      ? data.state.testRunDurationMs
      : 0;

  const seuilP95Ok = latP95 < 500;
  const zeroErreurOk = nbErr === 0;
  const zeroSurventeOk = exactGauge === 1;

  const lignes = [
    '',
    '=========================================================================',
    ' RAPPORT K6 — CHOC CONCURRENT 200 REQUÊTES SIMULTANÉES (ANTI-SURVENTE)',
    '=========================================================================',
    `  Cible HTTPS             : ${BASE_URL}/api/reservations (Host: ${PUBLIC_HOST})`,
    `  Utilisateurs simultanés : ${VUS_COUNT} VUs (1 requête chacun, tokens JWT distincts)`,
    `  Durée totale d'exécution: ${ (dureeTotaleMs / 1000).toFixed(2) } s (${Math.round(dureeTotaleMs)} ms)`,
    '-------------------------------------------------------------------------',
    '  RÉSULTATS HTTP & ANTI-SURVENTE :',
    `    - HTTP 201 (Réservations gagnantes) : ${nb201}`,
    `    - HTTP 409 (Conflits propres)       : ${nb409}`,
    `    - Erreurs inattendues (5xx / 429)   : ${nbErr}  [${zeroErreurOk ? 'OK' : 'ECHEC'}]`,
    `    - Jauge places_vendues_exactes      : ${exactGauge}  [${zeroSurventeOk ? 'ZÉRO SURVENTE' : 'ECHEC'}]`,
    '-------------------------------------------------------------------------',
    '  LATENCES POST /api/reservations (scénario rush_200_vus) :',
    `    - min   : ${fmtMs(latMin)}`,
    `    - avg   : ${fmtMs(latAvg)}`,
    `    - p(50) : ${fmtMs(latP50)}`,
    `    - p(90) : ${fmtMs(latP90)}`,
    `    - p(95) : ${fmtMs(latP95)}  (seuil < 500 ms : [${seuilP95Ok ? 'OK' : 'ECHEC'}])`,
    `    - p(99) : ${fmtMs(latP99)}`,
    `    - max   : ${fmtMs(latMax)}`,
    '=========================================================================',
    '',
  ];

  const sorties = {
    stdout: lignes.join('\n'),
  };
  sorties[SUMMARY_OUTPUT_PATH] = JSON.stringify(data, null, 2);
  return sorties;
}
