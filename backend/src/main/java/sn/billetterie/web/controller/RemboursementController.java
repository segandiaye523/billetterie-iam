package sn.billetterie.web.controller;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.RemboursementService;
import sn.billetterie.web.dto.RemboursementDtos.DecisionRemboursementRequest;
import sn.billetterie.web.dto.RemboursementDtos.DemandeRemboursementRequest;
import sn.billetterie.web.dto.RemboursementDtos.DemandeRemboursementVue;

@RestController
@Tag(name = "Remboursements", description = "Demandes de remboursement client, décision organisateur et remise en vente temps réel SSE")
public class RemboursementController {

    private final RemboursementService service;

    public RemboursementController(RemboursementService service) {
        this.service = service;
    }

    @PostMapping("/api/remboursements")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('CLIENT', 'ORGANISATEUR')")
    @Operation(summary = "Soumettre une demande de remboursement (CLIENT) ou exécuter un remboursement direct (ORGANISATEUR)")
    public DemandeRemboursementVue creerDemande(@AuthenticationPrincipal Jwt jwt,
                                                Authentication authentication,
                                                @Valid @RequestBody DemandeRemboursementRequest demande) {
        boolean estOrganisateur = possedeRole(authentication, "ROLE_ORGANISATEUR");
        boolean estClient = possedeRole(authentication, "ROLE_CLIENT");
        return service.creerDemandeOuRembourser(jwt.getSubject(), estOrganisateur, estClient, demande);
    }

    @GetMapping("/api/remboursements/mes")
    @PreAuthorize("hasRole('CLIENT')")
    @Operation(summary = "Lister les demandes de remboursement du client connecté")
    public List<DemandeRemboursementVue> mesDemandes(@AuthenticationPrincipal Jwt jwt) {
        return service.mesDemandes(jwt.getSubject());
    }

    @GetMapping("/api/organisateur/remboursements")
    @PreAuthorize("hasRole('ORGANISATEUR')")
    @Operation(summary = "Lister les demandes de remboursement sur les événements de l'organisateur")
    public List<DemandeRemboursementVue> demandesOrganisateur(@AuthenticationPrincipal Jwt jwt) {
        return service.demandesOrganisateur(jwt.getSubject());
    }

    @PostMapping("/api/organisateur/remboursements/{id}/approuver")
    @PreAuthorize("hasRole('ORGANISATEUR')")
    @Operation(summary = "Approuver une demande de remboursement, révoquer les billets et libérer les places")
    public DemandeRemboursementVue approuver(@AuthenticationPrincipal Jwt jwt,
                                             @PathVariable UUID id,
                                             @Valid @RequestBody(required = false) DecisionRemboursementRequest decision) {
        return service.approuver(jwt.getSubject(), id, decision);
    }

    @PostMapping("/api/organisateur/remboursements/{id}/refuser")
    @PreAuthorize("hasRole('ORGANISATEUR')")
    @Operation(summary = "Refuser une demande de remboursement avec motif optionnel")
    public DemandeRemboursementVue refuser(@AuthenticationPrincipal Jwt jwt,
                                           @PathVariable UUID id,
                                           @Valid @RequestBody(required = false) DecisionRemboursementRequest decision) {
        return service.refuser(jwt.getSubject(), id, decision);
    }

    private static boolean possedeRole(Authentication authentication, String role) {
        if (authentication == null || authentication.getAuthorities() == null) {
            return false;
        }
        return authentication.getAuthorities().stream()
                .anyMatch(autorite -> role.equals(autorite.getAuthority()));
    }
}
