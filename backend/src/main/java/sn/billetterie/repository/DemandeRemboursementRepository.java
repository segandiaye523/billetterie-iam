package sn.billetterie.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import sn.billetterie.domain.entity.DemandeRemboursement;
import sn.billetterie.domain.enums.StatutDemandeRemboursement;

public interface DemandeRemboursementRepository extends JpaRepository<DemandeRemboursement, UUID> {

    List<DemandeRemboursement> findByClientIdOrderByCreatedAtDesc(String clientId);

    boolean existsByReservationIdAndStatut(UUID reservationId, StatutDemandeRemboursement statut);

    Optional<DemandeRemboursement> findByReservationIdAndStatut(UUID reservationId, StatutDemandeRemboursement statut);

    @Query("""
           select d from DemandeRemboursement d
           where d.evenementId in (select e.id from Evenement e where e.organisateurId = :organisateurId)
           order by case when d.statut = sn.billetterie.domain.enums.StatutDemandeRemboursement.EN_ATTENTE then 0 else 1 end,
                    d.createdAt desc""")
    List<DemandeRemboursement> findPourOrganisateur(@Param("organisateurId") String organisateurId);
}
