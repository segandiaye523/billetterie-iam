package sn.billetterie.web.controller;

import java.time.Instant;
import java.util.Map;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Endpoints de vérification du RBAC (J1). Chaque espace est protégé deux fois :
 * par règle d'URL (SecurityConfig) et par @PreAuthorize.
 */
@RestController
@Tag(name = "Diagnostic RBAC", description = "Sondes de vérification du contrôle d'accès par rôle (RBAC)")
public class PingController {

    @GetMapping("/api/public/ping")
    @Operation(summary = "Sonde publique accessible sans authentification")
    public Map<String, Object> publicPing() {
        return pong("public");
    }

    @GetMapping("/api/organisateur/ping")
    @PreAuthorize("hasRole('ORGANISATEUR')")
    @Operation(summary = "Sonde réservée au rôle ORGANISATEUR")
    public Map<String, Object> organisateurPing() {
        return pong("organisateur");
    }

    @GetMapping("/api/controleur/ping")
    @PreAuthorize("hasRole('CONTROLEUR')")
    @Operation(summary = "Sonde réservée au rôle CONTROLEUR")
    public Map<String, Object> controleurPing() {
        return pong("controleur");
    }

    @GetMapping("/api/admin/ping")
    @PreAuthorize("hasRole('ADMIN')")
    @Operation(summary = "Sonde réservée au rôle ADMIN")
    public Map<String, Object> adminPing() {
        return pong("admin");
    }

    private static Map<String, Object> pong(String espace) {
        return Map.of("espace", espace, "statut", "OK", "horodatage", Instant.now().toString());
    }
}
