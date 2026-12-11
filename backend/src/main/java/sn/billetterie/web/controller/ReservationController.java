package sn.billetterie.web.controller;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.ReservationService;
import sn.billetterie.web.dto.ReservationDtos.ReservationRequest;
import sn.billetterie.web.dto.ReservationDtos.ReservationVue;

@RestController
@RequestMapping("/api/reservations")
@PreAuthorize("hasRole('CLIENT')")
@Tag(name = "Réservations", description = "Blocage temporaire anti-survente (verrou Redis + @Version JPA + contraintes PostgreSQL)")
public class ReservationController {

    private final ReservationService service;

    public ReservationController(ReservationService service) {
        this.service = service;
    }

    /** Bloque les places 10 minutes. 409 si une place vient d'être prise. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Réserver et bloquer temporairement (10 min) de 1 à 6 places numérotées")
    public ReservationVue reserver(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ReservationRequest demande) {
        return service.reserver(jwt.getSubject(), demande);
    }

    @GetMapping("/mes")
    @Operation(summary = "Lister les réservations du client connecté")
    public List<ReservationVue> mesReservations(@AuthenticationPrincipal Jwt jwt) {
        return service.mesReservations(jwt.getSubject());
    }

    @GetMapping("/{id}")
    @Operation(summary = "Consulter le détail d'une réservation du client connecté")
    public ReservationVue consulter(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.consulter(jwt.getSubject(), id);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Annuler une réservation en attente et libérer immédiatement ses places")
    public void annuler(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.annuler(jwt.getSubject(), id);
    }
}
