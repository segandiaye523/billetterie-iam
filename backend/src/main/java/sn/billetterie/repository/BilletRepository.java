package sn.billetterie.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import sn.billetterie.domain.entity.Billet;
import sn.billetterie.domain.enums.StatutBillet;

public interface BilletRepository extends JpaRepository<Billet, UUID> {

    List<Billet> findByClientIdOrderByCreatedAtDesc(String clientId);

    List<Billet> findByReservationId(UUID reservationId);

    List<Billet> findByEvenementIdOrderByCreatedAtDesc(UUID evenementId);

    Optional<Billet> findByJti(UUID jti);

    boolean existsByReservationId(UUID reservationId);

    boolean existsByReservationIdAndStatut(UUID reservationId, StatutBillet statut);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
           update Billet b
           set b.statut = :utilise, b.dateScan = :maintenant, b.controleurId = :controleurId
           where b.jti = :jti and b.jwtHash = :jwtHash and b.statut = :valide and b.expiresAt > :maintenant""")
    int consommerAtomiquement(@Param("jti") UUID jti,
                              @Param("jwtHash") String jwtHash,
                              @Param("valide") StatutBillet valide,
                              @Param("utilise") StatutBillet utilise,
                              @Param("controleurId") String controleurId,
                              @Param("maintenant") Instant maintenant);
}
