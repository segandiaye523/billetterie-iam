package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sn.billetterie.dto.BilletDtos.BilletOrganisateurVue;
import sn.billetterie.dto.BilletDtos.BilletVue;
import sn.billetterie.entity.Billet;
import sn.billetterie.entity.Evenement;
import sn.billetterie.exception.RessourceIntrouvableException;
import sn.billetterie.mapper.BilletMapper;
import sn.billetterie.repository.BilletRepository;
import sn.billetterie.repository.EvenementRepository;

@Service
public class BilletService {

    private static final String EN_TETE_CSV =
            "jti;reservation_id;categorie;place;prix_fcfa;statut;date_emission;date_scan";

    private final BilletRepository billets;
    private final EvenementRepository evenements;
    private final QrJwtService qrJwtService;

    public BilletService(BilletRepository billets, EvenementRepository evenements, QrJwtService qrJwtService) {
        this.billets = billets;
        this.evenements = evenements;
        this.qrJwtService = qrJwtService;
    }

    @Transactional(readOnly = true)
    public List<BilletVue> mesBillets(String clientId) {
        List<Billet> liste = billets.findByClientIdOrderByCreatedAtDesc(clientId);
        if (liste.isEmpty()) {
            return List.of();
        }
        Map<UUID, Evenement> parEvenement = evenements.findAllById(
                        liste.stream().map(Billet::getEvenementId).distinct().toList())
                .stream()
                .collect(Collectors.toMap(Evenement::getId, Function.identity(), (a, b) -> a));

        return liste.stream()
                .map(b -> versVue(b, parEvenement.get(b.getEvenementId())))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<BilletOrganisateurVue> billetsEvenementOrganisateur(String organisateurId, UUID evenementId) {
        verifierProprietaireEvenement(organisateurId, evenementId);
        return billets.findByEvenementIdOrderByCreatedAtDesc(evenementId).stream()
                .map(BilletMapper::versVueOrganisateur)
                .toList();
    }

    @Transactional(readOnly = true)
    public byte[] exporterBilletsCsv(String organisateurId, UUID evenementId) {
        verifierProprietaireEvenement(organisateurId, evenementId);
        List<Billet> liste = billets.findByEvenementIdOrderByCreatedAtDesc(evenementId);

        StringBuilder sb = new StringBuilder(256 + liste.size() * 120);
        sb.append('\uFEFF');
        sb.append(EN_TETE_CSV).append('\n');

        for (Billet b : liste) {
            sb.append(echapperCelluleCsv(b.getJti().toString())).append(';')
              .append(echapperCelluleCsv(b.getReservationId().toString())).append(';')
              .append(echapperCelluleCsv(b.getCategorieNom())).append(';')
              .append(echapperCelluleCsv(b.getRang() + b.getNumero())).append(';')
              .append(echapperCelluleCsv(b.getPrix().toPlainString())).append(';')
              .append(echapperCelluleCsv(b.getStatut().name())).append(';')
              .append(echapperCelluleCsv(b.getCreatedAt().toString())).append(';')
              .append(echapperCelluleCsv(b.getDateScan() != null ? b.getDateScan().toString() : ""))
              .append('\n');
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    private void verifierProprietaireEvenement(String organisateurId, UUID evenementId) {
        evenements.findByIdAndOrganisateurId(evenementId, organisateurId)
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));
    }

    /**
     * Neutralise toute injection de formules tableur (CSV Injection : {@code =}, {@code +}, {@code -}, {@code @},
     * tabulation ou retour chariot en tête de cellule) et échappe les séparateurs/guillemets.
     */
    static String echapperCelluleCsv(String brute) {
        if (brute == null || brute.isEmpty()) {
            return "";
        }
        String valeur = brute;
        char premier = valeur.charAt(0);
        if (premier == '=' || premier == '+' || premier == '-' || premier == '@'
                || premier == '\t' || premier == '\r') {
            valeur = "'" + valeur;
        }
        boolean contientSeparateur = valeur.indexOf(';') >= 0
                || valeur.indexOf('"') >= 0
                || valeur.indexOf('\n') >= 0
                || valeur.indexOf('\r') >= 0;
        if (contientSeparateur) {
            return "\"" + valeur.replace("\"", "\"\"") + "\"";
        }
        return valeur;
    }


    private BilletVue versVue(Billet b, Evenement evt) {
        return BilletMapper.versVue(b, evt, qrJwtService.genererQrDataUrl(b.getJwtToken()));
    }
}
