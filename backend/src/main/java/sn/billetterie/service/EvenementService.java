package sn.billetterie.service;

import java.math.BigDecimal;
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

import sn.billetterie.domain.entity.CategoriePlace;
import sn.billetterie.domain.entity.Evenement;
import sn.billetterie.domain.entity.Place;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;
import sn.billetterie.domain.enums.StatutEvenement;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.repository.ComptagePlaces;
import sn.billetterie.repository.EvenementRepository;
import sn.billetterie.repository.PlaceRepository;
import sn.billetterie.web.dto.EvenementDtos.CategorieCreation;
import sn.billetterie.web.dto.EvenementDtos.CategorieStats;
import sn.billetterie.web.dto.EvenementDtos.CategorieVue;
import sn.billetterie.web.dto.EvenementDtos.EvenementCreation;
import sn.billetterie.web.dto.EvenementDtos.EvenementDetail;
import sn.billetterie.web.dto.EvenementDtos.EvenementModification;
import sn.billetterie.web.dto.EvenementDtos.EvenementOrganisateurVue;
import sn.billetterie.web.dto.EvenementDtos.EvenementResume;
import sn.billetterie.web.dto.EvenementDtos.PlaceVue;
import sn.billetterie.web.exception.RegleMetierException;
import sn.billetterie.web.exception.RessourceIntrouvableException;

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
        return liste.stream().map(e -> {
            Map<UUID, Map<StatutPlace, Long>> parCategorie = comptages.getOrDefault(e.getId(), Map.of());
            long dispo = parCategorie.values().stream().mapToLong(m -> m.getOrDefault(StatutPlace.LIBRE, 0L)).sum();
            long capacite = e.getCategories().stream().mapToLong(CategoriePlace::getCapacite).sum();
            BigDecimal prixMin = e.getCategories().stream().map(CategoriePlace::getPrix)
                    .min(BigDecimal::compareTo).orElse(null);
            return new EvenementResume(e.getId(), e.getTitre(), e.getLieu(), e.getDateDebut(), e.getStatut(),
                    e.getTypeEvenement(), e.getImageUrl(), prixMin, dispo, capacite);
        }).toList();
    }

    @Transactional(readOnly = true)
    public EvenementDetail detail(UUID id) {
        Evenement e = visible(id);
        Map<UUID, Map<StatutPlace, Long>> parCategorie = comptages(List.of(id)).getOrDefault(id, Map.of());
        List<CategorieVue> categories = e.getCategories().stream()
                .map(c -> new CategorieVue(c.getId(), c.getNom(), c.getPrix(), c.getCapacite(), c.getPlacesParRang(),
                        parCategorie.getOrDefault(c.getId(), Map.of()).getOrDefault(StatutPlace.LIBRE, 0L)))
                .toList();
        return new EvenementDetail(e.getId(), e.getTitre(), e.getDescription(), e.getLieu(), e.getDateDebut(),
                e.getStatut(), e.getTypeEvenement(), e.getImageUrl(), categories);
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
        return liste.stream().map(e -> versVueOrganisateur(e, comptages.getOrDefault(e.getId(), Map.of()))).toList();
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
        return versVueOrganisateur(e, comptages(List.of(e.getId())).getOrDefault(e.getId(), Map.of()));
    }

    private static EvenementOrganisateurVue versVueOrganisateur(Evenement e, Map<UUID, Map<StatutPlace, Long>> parCategorie) {
        long libres = 0, bloquees = 0, vendues = 0, capacite = 0;
        BigDecimal recette = BigDecimal.ZERO;
        List<CategorieStats> stats = new ArrayList<>();
        for (CategoriePlace c : e.getCategories()) {
            Map<StatutPlace, Long> m = parCategorie.getOrDefault(c.getId(), Map.of());
            // Catégorie fraîchement créée (places pas encore flushées) : tout est libre
            long l = m.isEmpty() ? c.getCapacite() : m.getOrDefault(StatutPlace.LIBRE, 0L);
            long b = m.getOrDefault(StatutPlace.BLOQUEE, 0L);
            long v = m.getOrDefault(StatutPlace.VENDUE, 0L);
            stats.add(new CategorieStats(c.getId(), c.getNom(), c.getPrix(), c.getCapacite(), c.getPlacesParRang(), l, b, v));
            libres += l;
            bloquees += b;
            vendues += v;
            capacite += c.getCapacite();
            recette = recette.add(c.getPrix().multiply(BigDecimal.valueOf(v)));
        }
        return new EvenementOrganisateurVue(e.getId(), e.getTitre(), e.getDescription(), e.getLieu(), e.getDateDebut(),
                e.getStatut(), e.getTypeEvenement(), e.getImageUrl(),
                capacite, libres, bloquees, vendues, recette, stats);
    }
}
