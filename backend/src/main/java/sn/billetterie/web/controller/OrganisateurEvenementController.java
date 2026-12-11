package sn.billetterie.web.controller;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.BilletService;
import sn.billetterie.service.EvenementService;
import sn.billetterie.web.dto.BilletDtos.BilletOrganisateurVue;
import sn.billetterie.web.dto.EvenementDtos.EvenementCreation;
import sn.billetterie.web.dto.EvenementDtos.EvenementModification;
import sn.billetterie.web.dto.EvenementDtos.EvenementOrganisateurVue;

/** Gestion des événements par leur organisateur (propriété vérifiée sur le "sub" du JWT). */
@RestController
@RequestMapping("/api/organisateur/evenements")
@PreAuthorize("hasRole('ORGANISATEUR')")
@Tag(name = "Espace Organisateur", description = "Création, publication, annulation, statistiques et export CSV des événements de l'organisateur")
public class OrganisateurEvenementController {

    private static final MediaType MEDIA_CSV_UTF8 = new MediaType("text", "csv", StandardCharsets.UTF_8);

    private final EvenementService service;
    private final BilletService billetService;

    public OrganisateurEvenementController(EvenementService service, BilletService billetService) {
        this.service = service;
        this.billetService = billetService;
    }

    @GetMapping
    @Operation(summary = "Lister les événements appartenant à l'organisateur connecté")
    public List<EvenementOrganisateurVue> mesEvenements(@AuthenticationPrincipal Jwt jwt) {
        return service.mesEvenements(jwt.getSubject());
    }

    @GetMapping("/{id}")
    @Operation(summary = "Consulter les statistiques détaillées d'un événement de l'organisateur")
    public EvenementOrganisateurVue monEvenement(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.monEvenement(jwt.getSubject(), id);
    }

    @GetMapping("/{id}/billets")
    @Operation(summary = "Lister les billets émis pour un événement de l'organisateur")
    public List<BilletOrganisateurVue> billetsEvenement(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return billetService.billetsEvenementOrganisateur(jwt.getSubject(), id);
    }

    @GetMapping(value = "/{id}/billets.csv", produces = "text/csv")
    @Operation(summary = "Exporter en CSV les billets émis pour un événement")
    public ResponseEntity<byte[]> exporterBilletsCsv(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        byte[] csv = billetService.exporterBilletsCsv(jwt.getSubject(), id);
        return ResponseEntity.ok()
                .contentType(MEDIA_CSV_UTF8)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"billets-" + id + ".csv\"")
                .body(csv);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Créer un nouvel événement en brouillon avec génération automatique du plan de places")
    public EvenementOrganisateurVue creer(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody EvenementCreation demande) {
        return service.creer(jwt.getSubject(), demande);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Modifier les métadonnées d'un événement de l'organisateur")
    public EvenementOrganisateurVue modifier(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                             @Valid @RequestBody EvenementModification demande) {
        return service.modifier(jwt.getSubject(), id, demande);
    }

    @PostMapping("/{id}/publier")
    @Operation(summary = "Publier un événement brouillon au catalogue public")
    public EvenementOrganisateurVue publier(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.publier(jwt.getSubject(), id);
    }

    @PostMapping("/{id}/annuler")
    @Operation(summary = "Annuler un événement et rembourser automatiquement les réservations payées non scannées")
    public EvenementOrganisateurVue annuler(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.annuler(jwt.getSubject(), id);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Supprimer un événement encore à l'état de brouillon")
    public void supprimer(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.supprimer(jwt.getSubject(), id);
    }
}
