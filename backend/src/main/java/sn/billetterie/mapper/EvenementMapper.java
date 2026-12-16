package sn.billetterie.mapper;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import sn.billetterie.dto.EvenementDtos.CategorieStats;
import sn.billetterie.dto.EvenementDtos.CategorieVue;
import sn.billetterie.dto.EvenementDtos.EvenementDetail;
import sn.billetterie.dto.EvenementDtos.EvenementOrganisateurVue;
import sn.billetterie.dto.EvenementDtos.EvenementResume;
import sn.billetterie.entity.CategoriePlace;
import sn.billetterie.entity.Evenement;
import sn.billetterie.enums.StatutPlace;

/**
 * Conversion des événements vers leurs vues API.
 * {@code parCategorie} : nombre de places par statut, pour chaque catégorie (calculé par le service).
 */
public final class EvenementMapper {

    private EvenementMapper() {
    }

    public static EvenementResume versResume(Evenement e, Map<UUID, Map<StatutPlace, Long>> parCategorie) {
        long dispo = parCategorie.values().stream().mapToLong(m -> m.getOrDefault(StatutPlace.LIBRE, 0L)).sum();
        long capacite = e.getCategories().stream().mapToLong(CategoriePlace::getCapacite).sum();
        BigDecimal prixMin = e.getCategories().stream().map(CategoriePlace::getPrix)
                .min(BigDecimal::compareTo).orElse(null);
        return new EvenementResume(e.getId(), e.getTitre(), e.getLieu(), e.getDateDebut(), e.getStatut(),
                e.getTypeEvenement(), e.getImageUrl(), prixMin, dispo, capacite);
    }

    public static EvenementDetail versDetail(Evenement e, Map<UUID, Map<StatutPlace, Long>> parCategorie) {
        List<CategorieVue> categories = e.getCategories().stream()
                .map(c -> new CategorieVue(c.getId(), c.getNom(), c.getPrix(), c.getCapacite(), c.getPlacesParRang(),
                        parCategorie.getOrDefault(c.getId(), Map.of()).getOrDefault(StatutPlace.LIBRE, 0L)))
                .toList();
        return new EvenementDetail(e.getId(), e.getTitre(), e.getDescription(), e.getLieu(), e.getDateDebut(),
                e.getStatut(), e.getTypeEvenement(), e.getImageUrl(), categories);
    }

    public static EvenementOrganisateurVue versVueOrganisateur(Evenement e, Map<UUID, Map<StatutPlace, Long>> parCategorie) {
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
