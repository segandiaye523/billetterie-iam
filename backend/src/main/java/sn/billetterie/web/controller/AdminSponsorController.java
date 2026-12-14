package sn.billetterie.web.controller;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import sn.billetterie.service.SponsorService;
import sn.billetterie.web.dto.SponsorDtos.OrdreSponsorsRequete;
import sn.billetterie.web.dto.SponsorDtos.SponsorAdminVue;
import sn.billetterie.web.dto.SponsorDtos.SponsorRequete;
import sn.billetterie.web.exception.RegleMetierException;

/** Administration des sponsors (rôle ADMIN), chaque action étant tracée dans le journal d'audit. */
@RestController
@RequestMapping("/api/admin/sponsors")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Administration des sponsors", description = "Ajout, modification, logo, ordre d'affichage et retrait des partenaires")
public class AdminSponsorController {

    private final SponsorService service;

    public AdminSponsorController(SponsorService service) {
        this.service = service;
    }

    @GetMapping
    @Operation(summary = "Lister tous les sponsors, y compris inactifs ou hors période")
    public List<SponsorAdminVue> lister() {
        return service.lister();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Ajouter un sponsor")
    public SponsorAdminVue creer(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SponsorRequete demande) {
        return service.creer(jwt.getSubject(), nom(jwt), demande);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Modifier un sponsor (informations, niveau, période, activation)")
    public SponsorAdminVue modifier(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                    @Valid @RequestBody SponsorRequete demande) {
        return service.modifier(jwt.getSubject(), nom(jwt), id, demande);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Supprimer un sponsor et son logo")
    public void supprimer(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.supprimer(jwt.getSubject(), nom(jwt), id);
    }

    @PutMapping(path = "/{id}/logo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Importer le logo d'un sponsor (PNG, JPEG ou WebP, 512 Ko maximum)")
    public SponsorAdminVue importerLogo(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                        @RequestParam("fichier") MultipartFile fichier) {
        if (fichier.getSize() > SponsorService.TAILLE_MAX_LOGO) {
            throw new RegleMetierException("Logo trop volumineux (512 Ko maximum)");
        }
        try {
            return service.importerLogo(jwt.getSubject(), nom(jwt), id, fichier.getBytes());
        } catch (IOException e) {
            throw new RegleMetierException("Lecture du fichier impossible");
        }
    }

    @DeleteMapping("/{id}/logo")
    @Operation(summary = "Retirer le logo d'un sponsor")
    public SponsorAdminVue retirerLogo(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.retirerLogo(jwt.getSubject(), nom(jwt), id);
    }

    @PutMapping("/ordre")
    @Operation(summary = "Définir l'ordre d'affichage (liste complète des identifiants, de haut en bas)")
    public List<SponsorAdminVue> reordonner(@AuthenticationPrincipal Jwt jwt,
                                            @Valid @RequestBody OrdreSponsorsRequete demande) {
        return service.reordonner(jwt.getSubject(), nom(jwt), demande.ids());
    }

    private static String nom(Jwt jwt) {
        return jwt.getClaimAsString("preferred_username");
    }
}
