package sn.billetterie.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import sn.billetterie.domain.entity.Evenement;
import sn.billetterie.domain.enums.StatutEvenement;

public interface EvenementRepository extends JpaRepository<Evenement, UUID> {

    @EntityGraph(attributePaths = "categories")
    @Query("select e from Evenement e where e.statut = :statut and e.dateDebut > :apres order by e.dateDebut")
    List<Evenement> findCatalogue(@Param("statut") StatutEvenement statut, @Param("apres") Instant apres);

    @EntityGraph(attributePaths = "categories")
    List<Evenement> findByOrganisateurIdOrderByDateDebutDesc(String organisateurId);

    @EntityGraph(attributePaths = "categories")
    Optional<Evenement> findWithCategoriesById(UUID id);

    @EntityGraph(attributePaths = "categories")
    Optional<Evenement> findByIdAndOrganisateurId(UUID id, String organisateurId);
}
