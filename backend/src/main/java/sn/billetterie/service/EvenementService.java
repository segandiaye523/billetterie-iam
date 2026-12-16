package sn.billetterie.service;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sn.billetterie.dto.EvenementDtos.CategorieCreation;
import sn.billetterie.dto.EvenementDtos.EvenementCreation;
import sn.billetterie.dto.EvenementDtos.EvenementDetail;
import sn.billetterie.dto.EvenementDtos.EvenementModification;
import sn.billetterie.dto.EvenementDtos.EvenementOrganisateurVue;
import sn.billetterie.dto.EvenementDtos.EvenementResume;
import sn.billetterie.dto.EvenementDtos.PlaceVue;
import sn.billetterie.entity.CategoriePlace;
import sn.billetterie.entity.Evenement;
import sn.billetterie.entity.Place;
import sn.billetterie.enums.ActionAudit;
import sn.billetterie.enums.ResultatAudit;
import sn.billetterie.enums.StatutEvenement;
import sn.billetterie.enums.StatutPlace;
import sn.billetterie.exception.RegleMetierException;
import sn.billetterie.exception.RessourceIntrouvableException;
import sn.billetterie.mapper.EvenementMapper;
import sn.billetterie.repository.ComptagePlaces;
import sn.billetterie.repository.EvenementRepository;
import sn.billetterie.repository.PlaceRepository;

@Service
public class EvenementService {

    static final int CAPACITE_MAX_EVENEMENT = 20_000;

    private final EvenementRepository evenements;
    private final PlaceRepository places;
    private final RemboursementService remboursements;
    private final AuditService auditService;
    private final Clock horloge;

    public EvenementService(EvenementRepository evenements,
                            PlaceRepository places,
                            RemboursementService remboursements,
                            AuditService auditService,
                            Clock horloge) {
        this.evenements = evenements;
        this.places = places;
        this.remboursements = remboursements;
        this.auditService = auditService;
        this.horloge = horloge;
    }

    // =========================================================================
    // Public (visiteur)
    // =========================================================================

    @Transactional(readOnly = true)
    public List<EvenementResume> catalogue() {
        List<Evenement> liste = evenements.findCatalogue(StatutEvenement.PUBLIE, horloge.instant());
        Map<UUID, Map<UUID, Map<StatutPlace, Long>>> comptages = comptages(liste.stream().map(Evenement::getId).toList());
        return liste.stream()
                .map(e -> EvenementMapper.versResume(e, comptages.getOrDefault(e.getId(), Map.of())))
                .toList();
    }

    @Transactional(readOnly = true)
    public EvenementDetail detail(UUID id) {
        Evenement e = visible(id);
        Map<UUID, Map<StatutPlace, Long>> parCategorie = comptages(List.of(id)).getOrDefault(id, Map.of());
        return EvenementMapper.versDetail(e, parCategorie);
    }

    @Transactional(readOnly = true)
    public List<PlaceVue> plan(UUID id) {
        visible(id);
        return places.findPlan(id);
    }

    /** Un brouillon n'existe pas pour le public (404). */
    @Transactional(readOnly = true)
    public Evenement visible(UUID id) {
        return evenements.findWithCategoriesById(id)
                .filter(e -> e.getStatut() != StatutEvenement.BROUILLON)
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));
    }

    // =========================================================================
    // Organisateur (toujours filtré sur le propriétaire = "sub" du JWT)
    // =========================================================================

    @Transactional
    public EvenementOrganisateurVue creer(String organisateurId, EvenementCreation demande) {
        verifierCategories(demande.categories());
        Evenement e = new Evenement(organisateurId, demande.titre().trim(), demande.description(),
                demande.lieu().trim(), demande.dateDebut(), demande.typeEvenement(), demande.imageUrl());
        List<Place> nouvelles = new ArrayList<>();
        for (CategorieCreation c : demande.categories()) {
            CategoriePlace categorie = e.ajouterCategorie(c.nom().trim(), c.prix(), c.capacite(), c.placesParRang());
            for (int i = 0; i < c.capacite(); i++) {
                nouvelles.add(new Place(categorie, Place.rangPourIndex(i / c.placesParRang()), i % c.placesParRang() + 1));
            }
        }
        evenements.save(e);
        places.saveAll(nouvelles); // insertions groupées (hibernate.jdbc.batch_size)
        auditService.enregistrer(
                ActionAudit.EVENEMENT_CREE,
                organisateurId,
                null,
                "EVENEMENT",
                e.getId().toString(),
                ResultatAudit.SUCCES,
                "Événement créé en brouillon : " + e.getTitre(),
                "lieu=" + e.getLieu() + ", dateDebut=" + e.getDateDebut() + ", capacite=" + nouvelles.size());
        return versVueOrganisateur(e);
    }

    @Transactional(readOnly = true)
    public List<EvenementOrganisateurVue> mesEvenements(String organisateurId) {
        List<Evenement> liste = evenements.findByOrganisateurIdOrderByDateDebutDesc(organisateurId);
        Map<UUID, Map<UUID, Map<StatutPlace, Long>>> comptages = comptages(liste.stream().map(Evenement::getId).toList());
        return liste.stream().map(e -> EvenementMapper.versVueOrganisateur(e, comptages.getOrDefault(e.getId(), Map.of()))).toList();
    }

    @Transactional(readOnly = true)
    public EvenementOrganisateurVue monEvenement(String organisateurId, UUID id) {
        return versVueOrganisateur(proprietaire(organisateurId, id));
    }

    @Transactional
    public EvenementOrganisateurVue modifier(String organisateurId, UUID id, EvenementModification demande) {
        Evenement e = proprietaire(organisateurId, id);
        e.modifier(demande.titre().trim(), demande.description(), demande.lieu().trim(), demande.dateDebut(),
                demande.typeEvenement(), demande.imageUrl());
        return versVueOrganisateur(e);
    }

    @Transactional
    public EvenementOrganisateurVue publier(String organisateurId, UUID id) {
        Evenement e = proprietaire(organisateurId, id);
        if (!e.getDateDebut().isAfter(horloge.instant())) {
            throw new RegleMetierException("Impossible de publier un événement passé");
        }
        e.publier();
        auditService.enregistrer(
                ActionAudit.EVENEMENT_PUBLIE,
                organisateurId,
                null,
                "EVENEMENT",
                e.getId().toString(),
                ResultatAudit.SUCCES,
                "Événement publié au catalogue : " + e.getTitre(),
                "lieu=" + e.getLieu() + ", dateDebut=" + e.getDateDebut());
        return versVueOrganisateur(e);
    }

    /** Annulation de l'événement + remboursement automatique des réservations payées non utilisées. */
    @Transactional
    public EvenementOrganisateurVue annuler(String organisateurId, UUID id) {
        Evenement e = proprietaire(organisateurId, id);
        e.annuler();
        evenements.saveAndFlush(e);
        remboursements.rembourserEtLibererPourAnnulationEvenement(organisateurId, id);
        auditService.enregistrer(
                ActionAudit.EVENEMENT_ANNULE,
                organisateurId,
                null,
                "EVENEMENT",
                e.getId().toString(),
                ResultatAudit.SUCCES,
                "Événement annulé avec remboursement automatique : " + e.getTitre(),
                "lieu=" + e.getLieu() + ", dateDebut=" + e.getDateDebut());
        return versVueOrganisateur(proprietaire(organisateurId, id));
    }

    @Transactional
    public void supprimer(String organisateurId, UUID id) {
        Evenement e = proprietaire(organisateurId, id);
        if (e.getStatut() != StatutEvenement.BROUILLON) {
            throw new RegleMetierException("Seul un brouillon peut être supprimé ; annulez l'événement à la place");
        }
        places.deleteByEvenement(id);
        evenements.delete(e);
    }

    // =========================================================================
    // Utilitaires
    // =========================================================================

    private Evenement proprietaire(String organisateurId, UUID id) {
        return evenements.findByIdAndOrganisateurId(id, organisateurId)
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));
    }

    private static void verifierCategories(List<CategorieCreation> categories) {
        var noms = new HashSet<String>();
        long total = 0;
        for (CategorieCreation c : categories) {
            if (!noms.add(c.nom().trim().toLowerCase())) {
                throw new RegleMetierException("Nom de catégorie en double : " + c.nom());
            }
            total += c.capacite();
        }
        if (total > CAPACITE_MAX_EVENEMENT) {
            throw new RegleMetierException("Capacité totale limitée à " + CAPACITE_MAX_EVENEMENT + " places");
        }
    }

    /** evenementId -> categorieId -> statut -> nombre */
    private Map<UUID, Map<UUID, Map<StatutPlace, Long>>> comptages(Collection<UUID> evenementIds) {
        Map<UUID, Map<UUID, Map<StatutPlace, Long>>> resultat = new HashMap<>();
        if (evenementIds.isEmpty()) {
            return resultat;
        }
        for (ComptagePlaces c : places.compter(evenementIds)) {
            resultat.computeIfAbsent(c.evenementId(), k -> new HashMap<>())
                    .computeIfAbsent(c.categorieId(), k -> new HashMap<>())
                    .put(c.statut(), c.total());
        }
        return resultat;
    }

    private EvenementOrganisateurVue versVueOrganisateur(Evenement e) {
        return EvenementMapper.versVueOrganisateur(e, comptages(List.of(e.getId())).getOrDefault(e.getId(), Map.of()));
    }

}
