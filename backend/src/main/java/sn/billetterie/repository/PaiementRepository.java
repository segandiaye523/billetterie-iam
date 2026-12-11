package sn.billetterie.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import sn.billetterie.domain.entity.Paiement;
import sn.billetterie.domain.enums.StatutPaiement;

public interface PaiementRepository extends JpaRepository<Paiement, UUID> {

    Optional<Paiement> findFirstByReservationIdAndStatutOrderByCreatedAtDesc(UUID reservationId, StatutPaiement statut);

    Optional<Paiement> findByIdAndClientId(UUID id, String clientId);

    Optional<Paiement> findByReferenceExterne(String referenceExterne);

    List<Paiement> findByReservationIdOrderByCreatedAtDesc(UUID reservationId);

    List<Paiement> findByClientIdOrderByCreatedAtDesc(String clientId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Paiement p where p.id = :id")
    Optional<Paiement> findWithLockById(@Param("id") UUID id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from Paiement p where p.referenceExterne = :ref")
    Optional<Paiement> findWithLockByReferenceExterne(@Param("ref") String referenceExterne);
}
