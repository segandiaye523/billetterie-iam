package sn.billetterie.domain.enums;

/** Actions sensibles journalisées conformément à l'exigence F20. */
public enum ActionAudit {
    CONNEXION,
    PAIEMENT_INITIE,
    PAIEMENT_CONFIRME,
    PAIEMENT_ECHEC,
    REMBOURSEMENT_DEMANDE,
    REMBOURSEMENT_APPROUVE,
    REMBOURSEMENT_REFUSE,
    BILLET_SCANNE,
    EVENEMENT_CREE,
    EVENEMENT_PUBLIE,
    EVENEMENT_ANNULE,
    CHANGEMENT_ROLE,
    REVOCATION_SESSION
}
