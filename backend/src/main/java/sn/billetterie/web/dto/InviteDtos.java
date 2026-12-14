package sn.billetterie.web.dto;

import java.util.UUID;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import sn.billetterie.domain.enums.CanalLivraison;
import sn.billetterie.domain.enums.OperateurPaiement;
import sn.billetterie.web.dto.ReservationDtos.ReservationVue;

/** Achat sans compte (invité). */
public final class InviteDtos {

    private InviteDtos() {
    }

    /** Réponse à la réservation : le jeton n'est donné qu'une fois, le navigateur doit le conserver. */
    public record CommandeInviteVue(ReservationVue reservation, String jetonAcces) {
    }

    /**
     * Paiement d'un invité : téléphone Mobile Money + moyen de recevoir les billets.
     * Selon {@code canal}, {@code email} ou {@code whatsapp} est obligatoire (contrôlé dans le service).
     */
    public record PaiementInviteRequest(
            @NotNull OperateurPaiement operateur,
            @NotBlank
            @Pattern(regexp = "^\\+?(?:[0-9][\\s-]*){8,15}$",
                     message = "Numéro de téléphone invalide (8 à 15 chiffres attendus)")
            String telephone,
            @NotNull CanalLivraison canal,
            @Email(message = "Adresse e-mail invalide") @Size(max = 254) String email,
            @Size(max = 25) String whatsapp,
            @Size(max = 80) @Pattern(regexp = "^[^<>\"`]*$", message = "Nom invalide") String nom) {
    }

    public record LivraisonVue(CanalLivraison canal, String destinationMasquee) {
    }

    public record PaiementInviteVue(PaiementDtos.PaiementInitieVue paiement, LivraisonVue livraison) {
    }

    public record MessageWhatsAppVue(UUID id, String contenu, java.time.Instant envoyeLe) {
    }
}
