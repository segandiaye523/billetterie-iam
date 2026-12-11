package sn.billetterie.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import sn.billetterie.domain.entity.JournalAudit;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;

public interface JournalAuditRepository extends JpaRepository<JournalAudit, UUID> {

    @Query("""
            SELECT j FROM JournalAudit j
            WHERE (:filtrerAction = false OR j.action = :action)
              AND (:filtrerResultat = false OR j.resultat = :resultat)
              AND (:filtrerTexte = false
                   OR LOWER(j.resume) LIKE :motif
                   OR LOWER(COALESCE(j.acteurUsername, '')) LIKE :motif
                   OR LOWER(COALESCE(j.cibleId, '')) LIKE :motif)
            ORDER BY j.createdAt DESC
            """)
    List<JournalAudit> rechercher(@Param("filtrerAction") boolean filtrerAction,
                                  @Param("action") ActionAudit action,
                                  @Param("filtrerResultat") boolean filtrerResultat,
                                  @Param("resultat") ResultatAudit resultat,
                                  @Param("filtrerTexte") boolean filtrerTexte,
                                  @Param("motif") String motif,
                                  Pageable pageable);
}
