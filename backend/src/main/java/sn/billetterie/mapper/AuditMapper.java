package sn.billetterie.mapper;

import sn.billetterie.dto.AuditDtos.AuditEntryVue;
import sn.billetterie.entity.JournalAudit;

/** Conversion des entrées du journal d'audit vers leur vue API. */
public final class AuditMapper {

    private AuditMapper() {
    }

    /**
     * @param detailsDechiffres détails déjà déchiffrés par le service (le mapper ne manipule aucune clé)
     */
    public static AuditEntryVue versVue(JournalAudit j, String detailsDechiffres) {
        String brut = j.getDetailsChiffres();
        boolean chiffreEnBase = brut != null && brut.startsWith("v1:");
        return new AuditEntryVue(
                j.getId(),
                j.getAction().name(),
                j.getActeurId(),
                j.getActeurUsername(),
                j.getCibleType(),
                j.getCibleId(),
                j.getResultat().name(),
                j.getResume(),
                detailsDechiffres,
                chiffreEnBase,
                j.getCreatedAt());
    }
}
