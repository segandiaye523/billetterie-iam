package sn.billetterie.service;

import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;
import sn.billetterie.repository.UtilisateurRepository;
import sn.billetterie.web.dto.AdminDtos.MiseAJourRolesRequest;
import sn.billetterie.web.dto.AdminDtos.UtilisateurAdminVue;
import sn.billetterie.web.exception.KeycloakAdminException;
import sn.billetterie.web.exception.RegleMetierException;
import sn.billetterie.web.exception.RessourceIntrouvableException;

/**
 * Administration IAM centralisée via l'API Admin REST interne de Keycloak (Spring 6 {@link RestClient}) :
 * <ul>
 *     <li>Liste des comptes du realm {@code billetterie} enrichis des rôles effectifs et de l'état MFA TOTP</li>
 *     <li>Mise à jour des rôles métier avec application automatique du MFA obligatoire (F18 : {@code CONFIGURE_TOTP})</li>
 *     <li>Révocation immédiate des sessions SSO actives (F19 : {@code POST /logout})</li>
 *     <li>Traçabilité complète chiffrée dans {@code journal_audit} (F20)</li>
 * </ul>
 */
@Service
public class AdminUtilisateurService {

    private static final Logger log = LoggerFactory.getLogger(AdminUtilisateurService.class);

    private static final List<String> ORDRE_ROLES_METIER = List.of("CLIENT", "CONTROLEUR", "ORGANISATEUR", "ADMIN");
    private static final Set<String> ROLES_METIER = Set.copyOf(ORDRE_ROLES_METIER);
    private static final Set<String> ROLES_MFA_OBLIGATOIRE = Set.of("ORGANISATEUR", "ADMIN");
    private static final String ROLE_COMPOSITE_DEFAUT = "default-roles-billetterie";
    private static final String ACTION_CONFIGURE_TOTP = "CONFIGURE_TOTP";
    private static final String TYPE_CREDENTIAL_OTP = "otp";

    private static final ParameterizedTypeReference<List<KcUserRep>> LISTE_USERS_TYPE =
            new ParameterizedTypeReference<>() {};
    private static final ParameterizedTypeReference<List<KcRoleRep>> LISTE_ROLES_TYPE =
            new ParameterizedTypeReference<>() {};
    private static final ParameterizedTypeReference<List<KcCredentialRep>> LISTE_CREDENTIALS_TYPE =
            new ParameterizedTypeReference<>() {};
    private static final ParameterizedTypeReference<Map<String, Object>> MAP_JSON_TYPE =
            new ParameterizedTypeReference<>() {};

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record KcTokenResponse(
            @JsonProperty("access_token") String accessToken,
            @JsonProperty("expires_in") long expiresIn) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record KcUserRep(
            String id,
            String username,
            String email,
            String firstName,
            String lastName,
            Boolean enabled,
            List<String> requiredActions) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record KcRoleRep(String id, String name) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record KcCredentialRep(String id, String type) {
    }

    private record JetonCache(String accessToken, Instant expireA) {
    }

    private final RestClient restClient;
    private final String realm;
    private final String adminUser;
    private final String adminPassword;
    private final AuditService auditService;
    private final UtilisateurRepository utilisateurs;
    private final Clock horloge;

    private volatile JetonCache jetonAdminCache;

    public AdminUtilisateurService(
            @Value("${app.keycloak.internal-url}") String keycloakInternalUrl,
            @Value("${app.keycloak.realm:billetterie}") String realm,
            @Value("${app.keycloak.admin-user}") String adminUser,
            @Value("${app.keycloak.admin-password}") String adminPassword,
            AuditService auditService,
            UtilisateurRepository utilisateurs,
            Clock horloge) {
        String baseUrl = keycloakInternalUrl.endsWith("/")
                ? keycloakInternalUrl.substring(0, keycloakInternalUrl.length() - 1)
                : keycloakInternalUrl;

        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(10));

        this.restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .build();
        this.realm = realm;
        this.adminUser = adminUser;
        this.adminPassword = adminPassword;
        this.auditService = auditService;
        this.utilisateurs = utilisateurs;
        this.horloge = horloge;
    }

    /**
     * Liste les utilisateurs du realm {@code billetterie} enrichis de leurs rôles métier et de leur statut MFA.
     */
    public List<UtilisateurAdminVue> listerUtilisateurs() {
        return executerAvecJeton(token -> {
            List<KcUserRep> users = restClient.get()
                    .uri("/admin/realms/{realm}/users?max=100", realm)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .retrieve()
                    .body(LISTE_USERS_TYPE);
            if (users == null || users.isEmpty()) {
                return List.of();
            }

            return users.stream()
                    .map(u -> enrichirUtilisateur(token, u))
                    .sorted(Comparator.comparing(
                            u -> u.username() != null ? u.username().toLowerCase(Locale.ROOT) : ""))
                    .toList();
        });
    }

    /**
     * Met à jour les rôles realm métier d'un utilisateur Keycloak, impose {@code CONFIGURE_TOTP}
     * si un rôle sensible ({@code ORGANISATEUR} ou {@code ADMIN}) est attribué sans TOTP actif (F18),
     * et journalise l'opération (F20).
     */
    public UtilisateurAdminVue mettreAJourRoles(String adminId,
                                                String adminUsername,
                                                String userId,
                                                MiseAJourRolesRequest demande) {
        Set<String> nouveauxRolesSet = normaliserEtValiderRoles(demande.roles());
        if (adminId != null && adminId.equals(userId) && !nouveauxRolesSet.contains("ADMIN")) {
            throw new RegleMetierException("Un administrateur ne peut pas retirer son propre rôle ADMIN");
        }
        List<String> nouveauxRolesTries = trierRolesMetier(nouveauxRolesSet);

        return executerAvecJeton(token -> {
            Map<String, Object> userMap = chargerUserMapOu404(token, userId);
            String targetUsername = chaineDepuisMap(userMap, "username", userId);
            String targetEmail = chaineDepuisMap(userMap, "email", "n/a");

            Map<String, KcRoleRep> catalogue = chargerCatalogueRolesRealm(token);
            List<KcRoleRep> rolesDirects = listerRolesDirects(token, userId);
            List<String> anciensRoles = extraireRolesMetierEffectifs(token, userId);

            Set<String> nomsDirects = new LinkedHashSet<>();
            for (KcRoleRep r : rolesDirects) {
                if (r.name() != null) {
                    nomsDirects.add(r.name());
                }
            }

            // 1. Retrait des rôles métier désélectionnés (et du rôle composite par défaut si CLIENT est retiré)
            List<KcRoleRep> aRetirer = new ArrayList<>();
            for (KcRoleRep direct : rolesDirects) {
                if (direct.name() == null) {
                    continue;
                }
                if (ROLES_METIER.contains(direct.name()) && !nouveauxRolesSet.contains(direct.name())) {
                    aRetirer.add(new KcRoleRep(direct.id(), direct.name()));
                } else if (ROLE_COMPOSITE_DEFAUT.equals(direct.name()) && !nouveauxRolesSet.contains("CLIENT")) {
                    aRetirer.add(new KcRoleRep(direct.id(), direct.name()));
                }
            }
            if (!aRetirer.isEmpty()) {
                restClient.method(HttpMethod.DELETE)
                        .uri("/admin/realms/{realm}/users/{id}/role-mappings/realm", realm, userId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(aRetirer)
                        .retrieve()
                        .toBodilessEntity();
            }

            // 2. Ajout explicite des nouveaux rôles métier demandés
            List<KcRoleRep> aAjouter = new ArrayList<>();
            for (String roleDemande : nouveauxRolesTries) {
                if (!nomsDirects.contains(roleDemande)) {
                    KcRoleRep definition = catalogue.get(roleDemande);
                    if (definition == null) {
                        throw new RegleMetierException("Rôle introuvable dans le realm Keycloak : " + roleDemande);
                    }
                    aAjouter.add(new KcRoleRep(definition.id(), definition.name()));
                }
            }
            if (!aAjouter.isEmpty()) {
                restClient.post()
                        .uri("/admin/realms/{realm}/users/{id}/role-mappings/realm", realm, userId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(aAjouter)
                        .retrieve()
                        .toBodilessEntity();
            }

            // 3. F18 : MFA TOTP obligatoire dès qu'un utilisateur reçoit ORGANISATEUR ou ADMIN
            boolean mfaConfigure = possedeCredentialOtp(token, userId);
            List<String> actionsRequises = extraireListeChaines(userMap.get("requiredActions"));
            boolean mfaExigeParRole = nouveauxRolesSet.stream().anyMatch(ROLES_MFA_OBLIGATOIRE::contains);
            boolean totpAjoute = false;

            if (mfaExigeParRole && !mfaConfigure && !actionsRequises.contains(ACTION_CONFIGURE_TOTP)) {
                List<String> nouvellesActions = new ArrayList<>(actionsRequises);
                nouvellesActions.add(ACTION_CONFIGURE_TOTP);
                userMap.put("requiredActions", nouvellesActions);

                restClient.put()
                        .uri("/admin/realms/{realm}/users/{id}", realm, userId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body(userMap)
                        .retrieve()
                        .toBodilessEntity();
                totpAjoute = true;
                log.info("F18 : action requise CONFIGURE_TOTP imposée sur le compte {} (rôles={})",
                        targetUsername, nouveauxRolesTries);
            }

            synchroniserSnapshotRolesLocal(userId, nouveauxRolesTries);

            // 4. F20 : trace d'audit immuable avec détails sensibles chiffrés en AES-256-GCM
            String resume = "Changement de rôles IAM pour " + targetUsername
                    + " : " + anciensRoles + " -> " + nouveauxRolesTries;
            String details = "cibleUsername=" + targetUsername
                    + ", cibleEmail=" + targetEmail
                    + ", anciensRoles=" + anciensRoles
                    + ", nouveauxRoles=" + nouveauxRolesTries
                    + (totpAjoute ? ", mfaObligatoire=CONFIGURE_TOTP_IMPOSE" : "");
            auditService.enregistrer(
                    ActionAudit.CHANGEMENT_ROLE,
                    adminId,
                    adminUsername,
                    "UTILISATEUR",
                    userId,
                    ResultatAudit.SUCCES,
                    resume,
                    details);

            KcUserRep userFrais = chargerUserRepOu404(token, userId);
            return enrichirUtilisateur(token, userFrais);
        });
    }

    /**
     * Révoque immédiatement toutes les sessions SSO actives d'un utilisateur dans Keycloak (F19)
     * et enregistre l'action dans le journal d'audit (F20).
     */
    public void revoquerSessions(String adminId, String adminUsername, String userId) {
        executerAvecJeton(token -> {
            KcUserRep cible = chargerUserRepOu404(token, userId);

            restClient.post()
                    .uri("/admin/realms/{realm}/users/{id}/logout", realm, userId)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .retrieve()
                    .toBodilessEntity();

            String targetUsername = cible.username() != null ? cible.username() : userId;
            String targetEmail = cible.email() != null ? cible.email() : "n/a";

            log.info("F19 : sessions SSO révoquées immédiatement pour {} par l'admin {}",
                    targetUsername, adminUsername);

            auditService.enregistrer(
                    ActionAudit.REVOCATION_SESSION,
                    adminId,
                    adminUsername,
                    "UTILISATEUR",
                    userId,
                    ResultatAudit.SUCCES,
                    "Révocation immédiate des sessions SSO de " + targetUsername,
                    "cibleUsername=" + targetUsername + ", cibleEmail=" + targetEmail);
            return null;
        });
    }

    // -------------------------------------------------------------------------
    // Appels internes Keycloak Admin REST
    // -------------------------------------------------------------------------

    private UtilisateurAdminVue enrichirUtilisateur(String token, KcUserRep u) {
        List<String> rolesMetier = extraireRolesMetierEffectifs(token, u.id());
        boolean mfaConfigure = possedeCredentialOtp(token, u.id());
        boolean mfaEnAttente = u.requiredActions() != null
                && u.requiredActions().contains(ACTION_CONFIGURE_TOTP);

        return new UtilisateurAdminVue(
                u.id(),
                u.username(),
                u.email(),
                u.firstName(),
                u.lastName(),
                Boolean.TRUE.equals(u.enabled()),
                rolesMetier,
                mfaConfigure,
                mfaEnAttente);
    }

    private List<String> extraireRolesMetierEffectifs(String token, String userId) {
        List<KcRoleRep> composites = restClient.get()
                .uri("/admin/realms/{realm}/users/{id}/role-mappings/realm/composite", realm, userId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .retrieve()
                .body(LISTE_ROLES_TYPE);
        if (composites == null || composites.isEmpty()) {
            return List.of();
        }
        Set<String> presents = new LinkedHashSet<>();
        for (KcRoleRep r : composites) {
            if (r.name() != null && ROLES_METIER.contains(r.name())) {
                presents.add(r.name());
            }
        }
        return trierRolesMetier(presents);
    }

    private List<KcRoleRep> listerRolesDirects(String token, String userId) {
        List<KcRoleRep> directs = restClient.get()
                .uri("/admin/realms/{realm}/users/{id}/role-mappings/realm", realm, userId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .retrieve()
                .body(LISTE_ROLES_TYPE);
        return directs != null ? directs : List.of();
    }

    private boolean possedeCredentialOtp(String token, String userId) {
        List<KcCredentialRep> creds = restClient.get()
                .uri("/admin/realms/{realm}/users/{id}/credentials", realm, userId)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .retrieve()
                .body(LISTE_CREDENTIALS_TYPE);
        if (creds == null || creds.isEmpty()) {
            return false;
        }
        return creds.stream().anyMatch(c -> TYPE_CREDENTIAL_OTP.equalsIgnoreCase(c.type()));
    }

    private Map<String, KcRoleRep> chargerCatalogueRolesRealm(String token) {
        List<KcRoleRep> roles = restClient.get()
                .uri("/admin/realms/{realm}/roles", realm)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .retrieve()
                .body(LISTE_ROLES_TYPE);
        Map<String, KcRoleRep> parNom = new LinkedHashMap<>();
        if (roles != null) {
            for (KcRoleRep r : roles) {
                if (r.name() != null) {
                    parNom.put(r.name(), r);
                }
            }
        }
        return parNom;
    }

    private KcUserRep chargerUserRepOu404(String token, String userId) {
        try {
            KcUserRep user = restClient.get()
                    .uri("/admin/realms/{realm}/users/{id}", realm, userId)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .retrieve()
                    .body(KcUserRep.class);
            if (user == null) {
                throw new RessourceIntrouvableException("Utilisateur introuvable dans Keycloak");
            }
            return user;
        } catch (RestClientResponseException e) {
            if (e.getStatusCode() == HttpStatus.NOT_FOUND) {
                throw new RessourceIntrouvableException("Utilisateur introuvable dans Keycloak");
            }
            throw e;
        }
    }

    private Map<String, Object> chargerUserMapOu404(String token, String userId) {
        try {
            Map<String, Object> userMap = restClient.get()
                    .uri("/admin/realms/{realm}/users/{id}", realm, userId)
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .retrieve()
                    .body(MAP_JSON_TYPE);
            if (userMap == null) {
                throw new RessourceIntrouvableException("Utilisateur introuvable dans Keycloak");
            }
            return new LinkedHashMap<>(userMap);
        } catch (RestClientResponseException e) {
            if (e.getStatusCode() == HttpStatus.NOT_FOUND) {
                throw new RessourceIntrouvableException("Utilisateur introuvable dans Keycloak");
            }
            throw e;
        }
    }

    private <T> T executerAvecJeton(Function<String, T> action) {
        String token = obtenirJetonAdmin(false);
        try {
            return action.apply(token);
        } catch (RestClientResponseException e) {
            if (e.getStatusCode() == HttpStatus.UNAUTHORIZED) {
                String nouveauToken = obtenirJetonAdmin(true);
                try {
                    return action.apply(nouveauToken);
                } catch (RestClientException retryEx) {
                    throw traduireErreurKeycloak(retryEx);
                }
            }
            throw traduireErreurKeycloak(e);
        } catch (RestClientException e) {
            throw traduireErreurKeycloak(e);
        }
    }

    private synchronized String obtenirJetonAdmin(boolean forcerRenouvellement) {
        Instant maintenant = horloge.instant();
        JetonCache cache = this.jetonAdminCache;
        if (!forcerRenouvellement && cache != null && cache.expireA().isAfter(maintenant)) {
            return cache.accessToken();
        }

        MultiValueMap<String, String> formulaire = new LinkedMultiValueMap<>();
        formulaire.add("grant_type", "password");
        formulaire.add("client_id", "admin-cli");
        formulaire.add("username", adminUser);
        formulaire.add("password", adminPassword);

        try {
            KcTokenResponse reponse = restClient.post()
                    .uri("/realms/master/protocol/openid-connect/token")
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(formulaire)
                    .retrieve()
                    .body(KcTokenResponse.class);
            if (reponse == null || reponse.accessToken() == null || reponse.accessToken().isBlank()) {
                throw new KeycloakAdminException("Jeton d'administration Keycloak vide");
            }
            long validiteSecondes = Math.max(10L, reponse.expiresIn() - 15L);
            this.jetonAdminCache = new JetonCache(reponse.accessToken(), maintenant.plusSeconds(validiteSecondes));
            return reponse.accessToken();
        } catch (RestClientException e) {
            throw new KeycloakAdminException("Impossible d'authentifier le client d'administration Keycloak", e);
        }
    }

    private static RuntimeException traduireErreurKeycloak(RestClientException e) {
        if (e instanceof RestClientResponseException httpEx && httpEx.getStatusCode() == HttpStatus.NOT_FOUND) {
            return new RessourceIntrouvableException("Utilisateur ou ressource introuvable dans Keycloak");
        }
        return new KeycloakAdminException("Échec de l'opération d'administration IAM sur Keycloak", e);
    }

    private void synchroniserSnapshotRolesLocal(String userId, List<String> nouveauxRoles) {
        try {
            utilisateurs.findById(userId).ifPresent(u -> {
                String snapshot = String.join(",", nouveauxRoles);
                u.mettreAJourRolesSnapshot(snapshot.length() <= 120 ? snapshot : snapshot.substring(0, 120));
                utilisateurs.save(u);
            });
        } catch (Exception e) {
            log.debug("Mise à jour locale du snapshot de rôles pour {} ignorée : {}", userId, e.getMessage());
        }
    }

    private static Set<String> normaliserEtValiderRoles(List<String> rolesBruts) {
        if (rolesBruts == null || rolesBruts.isEmpty()) {
            throw new RegleMetierException("Au moins un rôle métier est requis");
        }
        Set<String> resultat = new LinkedHashSet<>();
        for (String role : rolesBruts) {
            if (role == null || role.isBlank()) {
                continue;
            }
            String normalise = role.trim().toUpperCase(Locale.ROOT);
            if (!ROLES_METIER.contains(normalise)) {
                throw new RegleMetierException(
                        "Rôle métier non autorisé : " + role + " (valeurs acceptées : CLIENT, CONTROLEUR, ORGANISATEUR, ADMIN)");
            }
            resultat.add(normalise);
        }
        if (resultat.isEmpty()) {
            throw new RegleMetierException("Au moins un rôle métier valide est requis");
        }
        return resultat;
    }

    private static List<String> trierRolesMetier(Set<String> roles) {
        return ORDRE_ROLES_METIER.stream()
                .filter(roles::contains)
                .toList();
    }

    private static String chaineDepuisMap(Map<String, Object> map, String cle, String defaut) {
        Object val = map.get(cle);
        return (val instanceof String s && !s.isBlank()) ? s : defaut;
    }

    private static List<String> extraireListeChaines(Object valeur) {
        if (!(valeur instanceof List<?> liste)) {
            return List.of();
        }
        List<String> resultat = new ArrayList<>(liste.size());
        for (Object elem : liste) {
            if (elem instanceof String s && !s.isBlank()) {
                resultat.add(s);
            }
        }
        return resultat;
    }
}
