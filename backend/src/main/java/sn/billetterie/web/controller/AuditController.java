package sn.billetterie.web.controller;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.AuditService;
import sn.billetterie.web.dto.AuditDtos.AuditEntryVue;

/** Consultation sécurisée du journal d'audit (F20) réservée au rôle {@code ADMIN}. */
@RestController
@RequestMapping("/api/audit")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Audit & Conformité", description = "Journal d'audit immuable (F20) avec déchiffrement AES-256-GCM à la volée pour l'administrateur")
public class AuditController {

    private final AuditService auditService;

    public AuditController(AuditService auditService) {
        this.auditService = auditService;
    }

    @GetMapping
    @Operation(summary = "Consulter et filtrer le journal d'audit des opérations sensibles")
    public List<AuditEntryVue> consulter(
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String resultat,
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "100") int limit) {
        return auditService.consulter(action, resultat, q, limit);
    }
}
