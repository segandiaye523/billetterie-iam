package sn.billetterie.web.dto;

import java.util.List;

import jakarta.validation.constraints.NotEmpty;

public final class AdminDtos {

    private AdminDtos() {
    }

    public record UtilisateurAdminVue(
            String id,
            String username,
            String email,
            String prenom,
            String nom,
            boolean actif,
            List<String> roles,
            boolean mfaConfigure,
            boolean mfaEnAttenteConfiguration
    ) {
    }

    public record MiseAJourRolesRequest(
            @NotEmpty(message = "Au moins un rôle métier est requis")
            List<String> roles
    ) {
    }
}
