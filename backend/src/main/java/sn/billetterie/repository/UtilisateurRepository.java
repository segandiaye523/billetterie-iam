package sn.billetterie.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import sn.billetterie.entity.Utilisateur;

public interface UtilisateurRepository extends JpaRepository<Utilisateur, String> {
}
