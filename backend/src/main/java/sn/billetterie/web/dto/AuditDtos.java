package sn.billetterie.web.dto;

import java.time.Instant;
import java.util.UUID;

public final class AuditDtos {

    private AuditDtos() {
    }

    public record AuditEntryVue(
            UUID id,
            String action,
            String acteurId,
            String acteurUsername,
            String cibleType,
            String cibleId,
            String resultat,
            String resume,
            String detailsDechiffres,
            boolean chiffreEnBase,
            Instant createdAt
    ) {
    }
}
