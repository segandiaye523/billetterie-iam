package sn.billetterie.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import sn.billetterie.domain.entity.Reservation;
import sn.billetterie.domain.enums.StatutReservation;

public interface ReservationRepository extends JpaRepository<Reservation, UUID> {

    record ReservationEchue(UUID id, UUID evenementId) {
    }

    @Query("""
           select new sn.billetterie.repository.ReservationRepository$ReservationEchue(r.id, r.evenementId)
           from Reservation r where r.statut = :statut and r.expiresAt < :maintenant
           order by r.expiresAt""")
    List<ReservationEchue> findEchues(@Param("statut") StatutReservation statut,
                                      @Param("maintenant") Instant maintenant,
                                      Pageable page);

    /**
     * Transition d'état atomique et conditionnelle : c'est elle qui arbitre
     * entre expiration, annulation et (J3) confirmation de paiement.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
           update Reservation r set r.statut = :nouveau, r.version = r.version + 1
           where r.id = :id and r.statut = :attendu""")
    int changerStatut(@Param("id") UUID id,
                      @Param("attendu") StatutReservation attendu,
                      @Param("nouveau") StatutReservation nouveau);

    /** Enregistre l'empreinte du jeton de retrait des billets (achat invité confirmé). */
    @Modifying(flushAutomatically = true)
    @Query("update Reservation r set r.jetonRetraitHash = :empreinte where r.id = :id and r.invite = true")
    int definirJetonRetrait(@Param("id") UUID id, @Param("empreinte") String empreinte);

    boolean existsByClientIdAndEvenementIdAndStatut(String clientId, UUID evenementId, StatutReservation statut);

    @EntityGraph(attributePaths = "lignes")
    List<Reservation> findByClientIdOrderByCreatedAtDesc(String clientId);

    @EntityGraph(attributePaths = "lignes")
    Optional<Reservation> findByIdAndClientId(UUID id, String clientId);

    @EntityGraph(attributePaths = "lignes")
    Optional<Reservation> findWithLignesById(UUID id);

    @EntityGraph(attributePaths = "lignes")
    List<Reservation> findWithLignesByIdIn(java.util.Collection<UUID> ids);

    List<Reservation> findByEvenementIdAndStatutIn(UUID evenementId, java.util.Collection<StatutReservation> statuts);
}
