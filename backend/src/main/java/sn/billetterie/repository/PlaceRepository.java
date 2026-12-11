package sn.billetterie.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import sn.billetterie.domain.entity.Place;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.web.dto.EvenementDtos.PlaceVue;

public interface PlaceRepository extends JpaRepository<Place, UUID> {

    /** Plan de salle (projection légère, sans charger les entités). */
    @Query("""
           select new sn.billetterie.web.dto.EvenementDtos$PlaceVue(p.id, p.rang, p.numero, p.categorie.id, p.statut)
           from Place p where p.evenementId = :evt
           order by p.categorie.id, length(p.rang), p.rang, p.numero""")
    List<PlaceVue> findPlan(@Param("evt") UUID evenementId);

    @Query("""
           select new sn.billetterie.repository.ComptagePlaces(p.evenementId, p.categorie.id, p.statut, count(p))
           from Place p where p.evenementId in :evts
           group by p.evenementId, p.categorie.id, p.statut""")
    List<ComptagePlaces> compter(@Param("evts") Collection<UUID> evenementIds);

    /** Places à bloquer, restreintes à l'événement visé (empêche de mélanger des événements). */
    @Query("select p from Place p join fetch p.categorie where p.id in :ids and p.evenementId = :evt")
    List<Place> findPourReservation(@Param("ids") Collection<UUID> ids, @Param("evt") UUID evenementId);

    @Query("select p.id from Place p where p.reservationId = :rid and p.statut = :statut")
    List<UUID> findIdsByReservation(@Param("rid") UUID reservationId, @Param("statut") StatutPlace statut);

    /** Libération atomique (expiration / annulation). Incrémente la version pour invalider tout écrivain concurrent. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
           update Place p set p.statut = :libre, p.reservationId = null, p.version = p.version + 1
           where p.reservationId = :rid and p.statut = :bloquee""")
    int liberer(@Param("rid") UUID reservationId,
                @Param("libre") StatutPlace libre,
                @Param("bloquee") StatutPlace bloquee);

    /** Confirmation de paiement : fige les places bloquées en VENDUE. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
           update Place p set p.statut = :vendue, p.version = p.version + 1
           where p.reservationId = :rid and p.statut = :bloquee""")
    int marquerVendues(@Param("rid") UUID reservationId,
                       @Param("bloquee") StatutPlace bloquee,
                       @Param("vendue") StatutPlace vendue);

    @Modifying
    @Query("delete from Place p where p.evenementId = :evt")
    int deleteByEvenement(@Param("evt") UUID evenementId);
}
