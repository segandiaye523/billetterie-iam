package sn.billetterie.service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sn.billetterie.domain.entity.Billet;
import sn.billetterie.domain.entity.DemandeRemboursement;
import sn.billetterie.domain.entity.Evenement;
import sn.billetterie.domain.entity.LigneReservation;
import sn.billetterie.domain.entity.Paiement;
import sn.billetterie.domain.entity.Reservation;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;
import sn.billetterie.domain.enums.StatutBillet;
import sn.billetterie.domain.enums.StatutDemandeRemboursement;
import sn.billetterie.domain.enums.StatutPaiement;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.domain.enums.StatutReservation;
import sn.billetterie.repository.BilletRepository;
import sn.billetterie.repository.DemandeRemboursementRepository;
import sn.billetterie.repository.EvenementRepository;
import sn.billetterie.repository.PaiementRepository;
import sn.billetterie.repository.PlaceRepository;
import sn.billetterie.repository.ReservationRepository;
import sn.billetterie.web.dto.EvenementDtos.PlaceStatut;
import sn.billetterie.web.dto.RemboursementDtos.DecisionRemboursementRequest;
import sn.billetterie.web.dto.RemboursementDtos.DemandeRemboursementRequest;
import sn.billetterie.web.dto.RemboursementDtos.DemandeRemboursementVue;
import sn.billetterie.web.exception.RegleMetierException;
import sn.billetterie.web.exception.RessourceIntrouvableException;

/**
 * Gestion transactionnelle des remboursements (F11) :
 * demande client, décision ou remboursement direct par l'organisateur propriétaire,
 * révocation des billets, libération des places {@code VENDUE -> LIBRE} et diffusion SSE temps réel.
 */
@Service
public class RemboursementService {

    private static final Logger log = LoggerFactory.getLogger(RemboursementService.class);
    private static final String MSG_BILLET_DEJA_SCANNE =
            "Impossible de rembourser : un billet a déjà été scanné à l'entrée";

    private static final Comparator<LigneReservation> ORDRE_LIGNES = Comparator
            .comparing(LigneReservation::getCategorieNom)
            .thenComparingInt(l -> l.getRang().length())
            .thenComparing(LigneReservation::getRang)
            .thenComparingInt(LigneReservation::getNumero);

    private final DemandeRemboursementRepository demandes;
    private final ReservationRepository reservations;
    private final EvenementRepository evenements;
    private final BilletRepository billets;
    private final PaiementRepository paiements;
    private final PlaceRepository places;
    private final ApplicationEventPublisher evenementsApplicatifs;
    private final AuditService auditService;
    private final Clock horloge;

    public RemboursementService(DemandeRemboursementRepository demandes,
                                ReservationRepository reservations,
                                EvenementRepository evenements,
                                BilletRepository billets,
                                PaiementRepository paiements,
                                PlaceRepository places,
                                ApplicationEventPublisher evenementsApplicatifs,
                                AuditService auditService,
                                Clock horloge) {
        this.demandes = demandes;
        this.reservations = reservations;
        this.evenements = evenements;
        this.billets = billets;
        this.paiements = paiements;
        this.places = places;
        this.evenementsApplicatifs = evenementsApplicatifs;
        this.auditService = auditService;
        this.horloge = horloge;
    }

    @Transactional
    public DemandeRemboursementVue creerDemandeOuRembourser(String utilisateurId,
                                                            boolean estOrganisateur,
                                                            boolean estClient,
                                                            DemandeRemboursementRequest requete) {
        Instant maintenant = horloge.instant();
        Reservation reservation = reservations.findWithLignesById(requete.reservationId())
                .orElseThrow(() -> new RessourceIntrouvableException("Réservation introuvable"));
        Evenement evenement = evenements.findById(reservation.getEvenementId())
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));

        String motif = requete.motif().trim();
        UUID reservationId = reservation.getId();
        UUID evenementId = evenement.getId();
        String evenementTitre = evenement.getTitre();
        String clientId = reservation.getClientId();
        BigDecimal montant = reservation.getMontantTotal();
        List<LigneReservation> lignes = List.copyOf(reservation.getLignes());

        // Cas 1 : Organisateur propriétaire de l'événement -> remboursement direct immédiat (F11)
        if (estOrganisateur && evenement.getOrganisateurId().equals(utilisateurId)) {
            verifierEligibiliteRemboursement(reservation.getStatut(), reservationId);

            Optional<UUID> idExistanteEnAttente = demandes
                    .findByReservationIdAndStatut(reservationId, StatutDemandeRemboursement.EN_ATTENTE)
                    .map(DemandeRemboursement::getId);

            executerRemboursementAtomique(reservationId, evenementId);

            DemandeRemboursement demande;
            if (idExistanteEnAttente.isPresent()) {
                demande = demandes.findById(idExistanteEnAttente.get())
                        .orElseThrow(() -> new RessourceIntrouvableException("Demande de remboursement introuvable"));
                demande.approuver(utilisateurId, motif, maintenant);
            } else {
                demande = DemandeRemboursement.approuveeDirectement(
                        reservationId, evenementId, clientId, montant, motif, utilisateurId, maintenant);
            }
            demandes.save(demande);

            auditService.enregistrer(
                    ActionAudit.REMBOURSEMENT_APPROUVE,
                    utilisateurId,
                    null,
                    "REMBOURSEMENT",
                    demande.getId().toString(),
                    ResultatAudit.SUCCES,
                    "Remboursement direct exécuté par l'organisateur (" + montant + " FCFA)",
                    "reservationId=" + reservationId + ", clientId=" + clientId + ", motif=" + motif);

            log.info("Remboursement direct exécuté par l'organisateur {} sur la réservation {}",
                    utilisateurId, reservationId);
            return versVue(demande, evenementTitre, lignes);
        }

        // Cas 2 : Client propriétaire de la réservation -> création d'une demande EN_ATTENTE
        if (estClient && clientId.equals(utilisateurId)) {
            verifierEligibiliteRemboursement(reservation.getStatut(), reservationId);
            if (demandes.existsByReservationIdAndStatut(reservationId, StatutDemandeRemboursement.EN_ATTENTE)) {
                throw new RegleMetierException(
                        "Une demande de remboursement est déjà en attente pour cette réservation");
            }

            DemandeRemboursement demande = new DemandeRemboursement(
                    reservationId, evenementId, clientId, montant, motif, maintenant);
            demandes.save(demande);

            auditService.enregistrer(
                    ActionAudit.REMBOURSEMENT_DEMANDE,
                    utilisateurId,
                    null,
                    "REMBOURSEMENT",
                    demande.getId().toString(),
                    ResultatAudit.SUCCES,
                    "Demande de remboursement soumise (" + montant + " FCFA)",
                    "reservationId=" + reservationId + ", evenement=" + evenementTitre + ", motif=" + motif);

            log.info("Demande de remboursement {} créée par le client {} pour la réservation {}",
                    demande.getId(), utilisateurId, reservationId);
            return versVue(demande, evenementTitre, lignes);
        }

        throw new RessourceIntrouvableException("Réservation introuvable");
    }

    @Transactional(readOnly = true)
    public List<DemandeRemboursementVue> mesDemandes(String clientId) {
        return versVues(demandes.findByClientIdOrderByCreatedAtDesc(clientId));
    }

    @Transactional(readOnly = true)
    public List<DemandeRemboursementVue> demandesOrganisateur(String organisateurId) {
        return versVues(demandes.findPourOrganisateur(organisateurId));
    }

    @Transactional
    public DemandeRemboursementVue approuver(String organisateurId,
                                             UUID demandeId,
                                             DecisionRemboursementRequest decision) {
        Instant maintenant = horloge.instant();
        DemandeRemboursement demande = chargerDemandePourOrganisateur(organisateurId, demandeId);
        if (demande.getStatut() != StatutDemandeRemboursement.EN_ATTENTE) {
            throw new RegleMetierException("Cette demande de remboursement a déjà été traitée");
        }

        UUID reservationId = demande.getReservationId();
        UUID evenementId = demande.getEvenementId();
        Reservation reservation = reservations.findWithLignesById(reservationId)
                .orElseThrow(() -> new RessourceIntrouvableException("Réservation introuvable"));
        Evenement evenement = evenements.findById(evenementId)
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));

        String evenementTitre = evenement.getTitre();
        List<LigneReservation> lignes = List.copyOf(reservation.getLignes());
        String commentaire = decision != null ? decision.commentaire() : null;

        verifierEligibiliteRemboursement(reservation.getStatut(), reservationId);
        executerRemboursementAtomique(reservationId, evenementId);

        // Relecture fraîche après clearAutomatically = true
        DemandeRemboursement demandeMaj = demandes.findById(demandeId)
                .orElseThrow(() -> new RessourceIntrouvableException("Demande de remboursement introuvable"));
        demandeMaj.approuver(organisateurId, commentaire, maintenant);
        demandes.save(demandeMaj);

        auditService.enregistrer(
                ActionAudit.REMBOURSEMENT_APPROUVE,
                organisateurId,
                null,
                "REMBOURSEMENT",
                demandeId.toString(),
                ResultatAudit.SUCCES,
                "Demande de remboursement approuvée (" + demandeMaj.getMontant() + " FCFA)",
                "reservationId=" + reservationId
                        + ", clientId=" + demandeMaj.getClientId()
                        + (commentaire != null ? ", commentaire=" + commentaire : ""));

        log.info("Demande de remboursement {} approuvée par l'organisateur {} (réservation {})",
                demandeId, organisateurId, reservationId);
        return versVue(demandeMaj, evenementTitre, lignes);
    }

    @Transactional
    public DemandeRemboursementVue refuser(String organisateurId,
                                           UUID demandeId,
                                           DecisionRemboursementRequest decision) {
        Instant maintenant = horloge.instant();
        DemandeRemboursement demande = chargerDemandePourOrganisateur(organisateurId, demandeId);
        if (demande.getStatut() != StatutDemandeRemboursement.EN_ATTENTE) {
            throw new RegleMetierException("Cette demande de remboursement a déjà été traitée");
        }

        Reservation reservation = reservations.findWithLignesById(demande.getReservationId()).orElse(null);
        String evenementTitre = evenements.findById(demande.getEvenementId()).map(Evenement::getTitre).orElse("");
        String commentaire = decision != null ? decision.commentaire() : null;

        demande.refuser(organisateurId, commentaire, maintenant);
        demandes.save(demande);

        auditService.enregistrer(
                ActionAudit.REMBOURSEMENT_REFUSE,
                organisateurId,
                null,
                "REMBOURSEMENT",
                demandeId.toString(),
                ResultatAudit.REFUSE,
                "Demande de remboursement refusée (" + demande.getMontant() + " FCFA)",
                "reservationId=" + demande.getReservationId()
                        + ", clientId=" + demande.getClientId()
                        + (commentaire != null ? ", commentaire=" + commentaire : ""));

        log.info("Demande de remboursement {} refusée par l'organisateur {}", demandeId, organisateurId);
        return versVue(demande, evenementTitre, reservation != null ? reservation.getLignes() : List.of());
    }

    /**
     * Appelé lors de l'annulation complète d'un événement par son organisateur :
     * rembourse toutes les réservations {@code PAYEE} non utilisées et libère les réservations {@code EN_ATTENTE}.
     */
    @Transactional
    public void rembourserEtLibererPourAnnulationEvenement(String organisateurId, UUID evenementId) {
        Instant maintenant = horloge.instant();
        List<Reservation> actives = reservations.findByEvenementIdAndStatutIn(
                evenementId, List.of(StatutReservation.PAYEE, StatutReservation.EN_ATTENTE));
        if (actives.isEmpty()) {
            return;
        }

        record CibleReservation(UUID id, String clientId, BigDecimal montant, StatutReservation statut) {
        }
        List<CibleReservation> cibles = actives.stream()
                .map(r -> new CibleReservation(r.getId(), r.getClientId(), r.getMontantTotal(), r.getStatut()))
                .toList();

        List<PlaceStatut> modificationsSse = new ArrayList<>();

        for (CibleReservation cible : cibles) {
            if (cible.statut() == StatutReservation.EN_ATTENTE) {
                if (reservations.changerStatut(cible.id(), StatutReservation.EN_ATTENTE, StatutReservation.ANNULEE) > 0) {
                    List<UUID> liberees = places.findIdsByReservation(cible.id(), StatutPlace.BLOQUEE);
                    places.liberer(cible.id(), StatutPlace.LIBRE, StatutPlace.BLOQUEE);
                    liberees.forEach(pid -> modificationsSse.add(new PlaceStatut(pid, StatutPlace.LIBRE)));
                }
            } else if (cible.statut() == StatutReservation.PAYEE) {
                if (billets.existsByReservationIdAndStatut(cible.id(), StatutBillet.UTILISE)) {
                    continue;
                }
                if (reservations.changerStatut(cible.id(), StatutReservation.PAYEE, StatutReservation.ANNULEE) > 0) {
                    List<UUID> liberees = places.findIdsByReservation(cible.id(), StatutPlace.VENDUE);
                    places.liberer(cible.id(), StatutPlace.LIBRE, StatutPlace.VENDUE);
                    liberees.forEach(pid -> modificationsSse.add(new PlaceStatut(pid, StatutPlace.LIBRE)));

                    marquerBilletsEtPaiementsRembourses(cible.id());

                    Optional<DemandeRemboursement> existante = demandes.findByReservationIdAndStatut(
                            cible.id(), StatutDemandeRemboursement.EN_ATTENTE);
                    if (existante.isPresent()) {
                        DemandeRemboursement d = existante.get();
                        d.approuver(organisateurId, "Événement annulé par l'organisateur", maintenant);
                        demandes.save(d);
                    } else {
                        demandes.save(DemandeRemboursement.approuveeDirectement(
                                cible.id(),
                                evenementId,
                                cible.clientId(),
                                cible.montant(),
                                "Annulation de l'événement par l'organisateur",
                                organisateurId,
                                maintenant));
                    }
                }
            }
        }

        if (!modificationsSse.isEmpty()) {
            evenementsApplicatifs.publishEvent(new PlacesModifieesEvent(evenementId, modificationsSse));
        }
    }

    // -------------------------------------------------------------------------
    // Traitements internes
    // -------------------------------------------------------------------------

    private void verifierEligibiliteRemboursement(StatutReservation statutReservation, UUID reservationId) {
        if (statutReservation != StatutReservation.PAYEE) {
            throw new RegleMetierException("Seule une réservation payée peut être remboursée");
        }
        if (billets.existsByReservationIdAndStatut(reservationId, StatutBillet.UTILISE)) {
            throw new RegleMetierException(MSG_BILLET_DEJA_SCANNE);
        }
    }

    private void executerRemboursementAtomique(UUID reservationId, UUID evenementId) {
        int majReservation = reservations.changerStatut(
                reservationId, StatutReservation.PAYEE, StatutReservation.ANNULEE);
        if (majReservation == 0) {
            throw new RegleMetierException("Seule une réservation payée peut être remboursée");
        }

        List<UUID> placesVendues = places.findIdsByReservation(reservationId, StatutPlace.VENDUE);
        places.liberer(reservationId, StatutPlace.LIBRE, StatutPlace.VENDUE);

        marquerBilletsEtPaiementsRembourses(reservationId);

        if (!placesVendues.isEmpty()) {
            evenementsApplicatifs.publishEvent(new PlacesModifieesEvent(
                    evenementId,
                    placesVendues.stream().map(id -> new PlaceStatut(id, StatutPlace.LIBRE)).toList()));
        }
    }

    private void marquerBilletsEtPaiementsRembourses(UUID reservationId) {
        List<Billet> billetsReservation = billets.findByReservationId(reservationId);
        for (Billet billet : billetsReservation) {
            if (billet.getStatut() == StatutBillet.UTILISE) {
                throw new RegleMetierException(MSG_BILLET_DEJA_SCANNE);
            }
            billet.marquerRembourse();
        }
        billets.saveAll(billetsReservation);

        List<Paiement> paiementsSucces = paiements.findByReservationIdOrderByCreatedAtDesc(reservationId)
                .stream()
                .filter(p -> p.getStatut() == StatutPaiement.SUCCES)
                .toList();
        for (Paiement paiement : paiementsSucces) {
            paiement.marquerRembourse();
        }
        if (!paiementsSucces.isEmpty()) {
            paiements.saveAll(paiementsSucces);
        }
    }

    private DemandeRemboursement chargerDemandePourOrganisateur(String organisateurId, UUID demandeId) {
        DemandeRemboursement demande = demandes.findById(demandeId)
                .orElseThrow(() -> new RessourceIntrouvableException("Demande de remboursement introuvable"));
        Evenement evenement = evenements.findById(demande.getEvenementId())
                .orElseThrow(() -> new RessourceIntrouvableException("Demande de remboursement introuvable"));
        if (!evenement.getOrganisateurId().equals(organisateurId)) {
            throw new RessourceIntrouvableException("Demande de remboursement introuvable");
        }
        return demande;
    }

    private List<DemandeRemboursementVue> versVues(List<DemandeRemboursement> liste) {
        if (liste.isEmpty()) {
            return List.of();
        }
        Map<UUID, String> titresParEvenement = evenements.findAllById(
                        liste.stream().map(DemandeRemboursement::getEvenementId).distinct().toList())
                .stream()
                .collect(Collectors.toMap(Evenement::getId, Evenement::getTitre, (a, b) -> a));

        Map<UUID, Reservation> parReservation = reservations.findWithLignesByIdIn(
                        liste.stream().map(DemandeRemboursement::getReservationId).distinct().toList())
                .stream()
                .collect(Collectors.toMap(Reservation::getId, Function.identity(), (a, b) -> a));

        return liste.stream()
                .map(d -> {
                    Reservation r = parReservation.get(d.getReservationId());
                    List<LigneReservation> lignes = r != null ? r.getLignes() : List.of();
                    return versVue(d, titresParEvenement.getOrDefault(d.getEvenementId(), ""), lignes);
                })
                .toList();
    }

    private static DemandeRemboursementVue versVue(DemandeRemboursement d,
                                                   String evenementTitre,
                                                   List<LigneReservation> lignes) {
        List<LigneReservation> triees = lignes == null
                ? List.of()
                : lignes.stream().sorted(ORDRE_LIGNES).toList();
        String resume = triees.stream()
                .map(l -> l.getCategorieNom() + " " + l.getRang() + l.getNumero())
                .collect(Collectors.joining(", "));

        return new DemandeRemboursementVue(
                d.getId(),
                d.getReservationId(),
                d.getEvenementId(),
                evenementTitre,
                d.getMontant(),
                triees.size(),
                resume,
                d.getMotif(),
                d.getStatut(),
                d.getCommentaireOrganisateur(),
                d.getCreatedAt(),
                d.getProcessedAt());
    }
}
