package sn.billetterie.web.controller;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.AuditService;
import sn.billetterie.web.dto.MeResponse;

/** Profil de l'utilisateur courant, extrait du token Keycloak (preuve SSO de bout en bout). */
@RestController
@RequestMapping("/api/me")
@Tag(name = "Identité SSO", description = "Profil OIDC de l'utilisateur authentifié et synchronisation chiffrée AES-256-GCM")
public class MeController {

    private final AuditService auditService;

    public MeController(AuditService auditService) {
        this.auditService = auditService;
    }

    @GetMapping
    @Operation(summary = "Récupérer le profil et les rôles RBAC extraits du jeton JWT Keycloak")
    public MeResponse me(@AuthenticationPrincipal Jwt jwt,
                         JwtAuthenticationToken authentication,
                         HttpServletRequest request) {
        List<String> roles = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .map(a -> a.replaceFirst("^ROLE_", ""))
                .sorted()
                .toList();

        auditService.enregistrerConnexionEtSynchroniserProfil(jwt, roles, extraireIpSource(request));

        return new MeResponse(
                jwt.getSubject(),
                jwt.getClaimAsString("preferred_username"),
                jwt.getClaimAsString("email"),
                jwt.getClaimAsString("name"),
                roles);
    }

    private static String extraireIpSource(HttpServletRequest request) {
        if (request == null) {
            return "inconnue";
        }
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            int virgule = xff.indexOf(',');
            return (virgule > 0 ? xff.substring(0, virgule) : xff).trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }
}
