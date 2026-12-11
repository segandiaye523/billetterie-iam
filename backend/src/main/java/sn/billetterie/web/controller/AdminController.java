package sn.billetterie.web.controller;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.AdminUtilisateurService;
import sn.billetterie.web.dto.AdminDtos.MiseAJourRolesRequest;
import sn.billetterie.web.dto.AdminDtos.UtilisateurAdminVue;

/** Administration IAM des comptes, rôles RBAC, MFA obligatoire (F18) et sessions SSO Keycloak (F19). */
@RestController
@RequestMapping("/api/admin/utilisateurs")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Administration IAM", description = "Gestion des utilisateurs Keycloak, attribution des rôles RBAC, politique MFA TOTP (F18) et révocation de sessions (F19)")
public class AdminController {

    private final AdminUtilisateurService adminService;

    public AdminController(AdminUtilisateurService adminService) {
        this.adminService = adminService;
    }

    @GetMapping
    @Operation(summary = "Lister les utilisateurs du realm billetterie avec leurs rôles et statut MFA")
    public List<UtilisateurAdminVue> listerUtilisateurs() {
        return adminService.listerUtilisateurs();
    }

    @PutMapping("/{userId}/roles")
    @Operation(summary = "Mettre à jour les rôles métier d'un utilisateur et imposer MFA TOTP si ORGANISATEUR/ADMIN (F18)")
    public UtilisateurAdminVue mettreAJourRoles(@AuthenticationPrincipal Jwt jwt,
                                                @PathVariable String userId,
                                                @Valid @RequestBody MiseAJourRolesRequest demande) {
        return adminService.mettreAJourRoles(
                jwt.getSubject(),
                jwt.getClaimAsString("preferred_username"),
                userId,
                demande);
    }

    @PostMapping("/{userId}/revoquer-sessions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Révoquer immédiatement toutes les sessions SSO actives d'un utilisateur (F19)")
    public void revoquerSessions(@AuthenticationPrincipal Jwt jwt,
                                 @PathVariable String userId) {
        adminService.revoquerSessions(
                jwt.getSubject(),
                jwt.getClaimAsString("preferred_username"),
                userId);
    }
}
