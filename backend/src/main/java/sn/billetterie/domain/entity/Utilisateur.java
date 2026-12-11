package sn.billetterie.domain.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * Référentiel local synchronisé depuis le jeton OIDC Keycloak.
 * Les données personnelles (e-mail, nom complet) sont stockées chiffrées en AES-256-GCM.
 */
@Entity
@Table(name = "utilisateur")
public class Utilisateur {

    @Id
    @Column(name = "keycloak_id", nullable = false, length = 64)
    private String keycloakId;

    @Column(nullable = false, length = 120)
    private String username;

    @Column(name = "email_chiffre", columnDefinition = "text")
    private String emailChiffre;

    @Column(name = "nom_complet_chiffre", columnDefinition = "text")
    private String nomCompletChiffre;

    @Column(name = "roles_snapshot", nullable = false, length = 120)
    private String rolesSnapshot;

    @Column(name = "derniere_connexion", nullable = false)
    private Instant derniereConnexion;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected Utilisateur() {
    }

    public Utilisateur(String keycloakId,
                       String username,
                       String emailChiffre,
                       String nomCompletChiffre,
                       String rolesSnapshot,
                       Instant maintenant) {
        this.keycloakId = keycloakId;
        this.username = username;
        this.emailChiffre = emailChiffre;
        this.nomCompletChiffre = nomCompletChiffre;
        this.rolesSnapshot = rolesSnapshot;
        this.derniereConnexion = maintenant;
        this.createdAt = maintenant;
    }

    public void synchroniser(String username,
                             String emailChiffre,
                             String nomCompletChiffre,
                             String rolesSnapshot,
                             Instant maintenant) {
        this.username = username;
        this.emailChiffre = emailChiffre;
        this.nomCompletChiffre = nomCompletChiffre;
        this.rolesSnapshot = rolesSnapshot;
        this.derniereConnexion = maintenant;
    }

    public void mettreAJourRolesSnapshot(String rolesSnapshot) {
        this.rolesSnapshot = rolesSnapshot;
    }

    public String getKeycloakId() { return keycloakId; }
    public String getUsername() { return username; }
    public String getEmailChiffre() { return emailChiffre; }
    public String getNomCompletChiffre() { return nomCompletChiffre; }
    public String getRolesSnapshot() { return rolesSnapshot; }
    public Instant getDerniereConnexion() { return derniereConnexion; }
    public Instant getCreatedAt() { return createdAt; }
}
