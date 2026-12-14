package sn.billetterie.service;

import java.time.Clock;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sn.billetterie.domain.entity.Sponsor;
import sn.billetterie.domain.entity.SponsorLogo;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;
import sn.billetterie.repository.SponsorLogoRepository;
import sn.billetterie.repository.SponsorRepository;
import sn.billetterie.web.dto.SponsorDtos.SponsorAdminVue;
import sn.billetterie.web.dto.SponsorDtos.SponsorPublicVue;
import sn.billetterie.web.dto.SponsorDtos.SponsorRequete;
import sn.billetterie.web.exception.RegleMetierException;
import sn.billetterie.web.exception.RessourceIntrouvableException;

/** Gestion des sponsors : vitrine publique et administration (ADMIN), avec traçabilité F20. */
@Service
public class SponsorService {

    /** Taille maximale d'un logo importé. */
    public static final int TAILLE_MAX_LOGO = 512 * 1024;

    private final SponsorRepository sponsors;
    private final SponsorLogoRepository logos;
    private final AuditService auditService;
    private final Clock horloge;

    public SponsorService(SponsorRepository sponsors, SponsorLogoRepository logos,
                          AuditService auditService, Clock horloge) {
        this.sponsors = sponsors;
        this.logos = logos;
        this.auditService = auditService;
        this.horloge = horloge;
    }

    // ---------------------------------------------------------------- Public

    @Transactional(readOnly = true)
    public List<SponsorPublicVue> vitrine() {
        LocalDate aujourdhui = LocalDate.now(horloge);
        return triesPourAffichage().stream()
                .filter(s -> s.estVisible(aujourdhui))
                .map(s -> new SponsorPublicVue(s.getId(), s.getNom(), s.getDescription(), s.getSiteWeb(),
                        s.getNiveau(), s.logoUrl()))
                .toList();
    }

    /**
     * Ordre d'affichage : niveau (rang de l'énumération, PLATINE d'abord — un tri SQL sur la
     * colonne texte serait alphabétique), puis ordre manuel, puis nom.
     */
    private List<Sponsor> triesPourAffichage() {
        return sponsors.findAll().stream()
                .sorted(Comparator.comparing(Sponsor::getNiveau)
                        .thenComparingInt(Sponsor::getOrdre)
                        .thenComparing(Sponsor::getNom, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    @Transactional(readOnly = true)
    public SponsorLogo logo(UUID id) {
        return logos.findById(id).orElseThrow(() -> new RessourceIntrouvableException("Logo introuvable"));
    }

    // ---------------------------------------------------------------- Administration

    @Transactional(readOnly = true)
    public List<SponsorAdminVue> lister() {
        return triesPourAffichage().stream().map(this::versVueAdmin).toList();
    }

    @Transactional
    public SponsorAdminVue creer(String acteurId, String acteur, SponsorRequete r) {
        int ordre = r.ordre() != null ? r.ordre() : (int) sponsors.count() * 10 + 10;
        Sponsor s = new Sponsor(r.nom(), r.description(), r.siteWeb(), r.niveau(), ordre, r.actif(),
                r.dateDebut(), r.dateFin(), horloge.instant());
        sponsors.save(s);
        tracer(ActionAudit.SPONSOR_CREE, acteurId, acteur, s, "Sponsor ajouté : " + s.getNom());
        return versVueAdmin(s);
    }

    @Transactional
    public SponsorAdminVue modifier(String acteurId, String acteur, UUID id, SponsorRequete r) {
        Sponsor s = trouver(id);
        s.modifier(r.nom(), r.description(), r.siteWeb(), r.niveau(),
                r.ordre() != null ? r.ordre() : s.getOrdre(), r.actif(), r.dateDebut(), r.dateFin());
        tracer(ActionAudit.SPONSOR_MODIFIE, acteurId, acteur, s,
                "Sponsor modifié : " + s.getNom() + (s.isActif() ? "" : " (désactivé)"));
        return versVueAdmin(s);
    }

    @Transactional
    public void supprimer(String acteurId, String acteur, UUID id) {
        Sponsor s = trouver(id);
        logos.deleteById(id);
        sponsors.delete(s);
        tracer(ActionAudit.SPONSOR_SUPPRIME, acteurId, acteur, s, "Sponsor supprimé : " + s.getNom());
    }

    @Transactional
    public SponsorAdminVue importerLogo(String acteurId, String acteur, UUID id, byte[] contenu) {
        Sponsor s = trouver(id);
        String type = detecterTypeImage(contenu);
        SponsorLogo logo = logos.findById(id).orElse(null);
        if (logo == null) {
            logos.save(new SponsorLogo(id, type, contenu));
        } else {
            logo.remplacer(type, contenu);
        }
        s.logoImporte(horloge.instant());
        tracer(ActionAudit.SPONSOR_MODIFIE, acteurId, acteur, s,
                "Logo importé pour " + s.getNom() + " (" + type + ", " + contenu.length / 1024 + " Ko)");
        return versVueAdmin(s);
    }

    @Transactional
    public SponsorAdminVue retirerLogo(String acteurId, String acteur, UUID id) {
        Sponsor s = trouver(id);
        logos.deleteById(id);
        s.logoRetire();
        tracer(ActionAudit.SPONSOR_MODIFIE, acteurId, acteur, s, "Logo retiré pour " + s.getNom());
        return versVueAdmin(s);
    }

    /** Applique l'ordre d'affichage reçu (liste complète des identifiants, de haut en bas). */
    @Transactional
    public List<SponsorAdminVue> reordonner(String acteurId, String acteur, List<UUID> ids) {
        Map<UUID, Sponsor> parId = new HashMap<>();
        sponsors.findAll().forEach(s -> parId.put(s.getId(), s));
        if (ids.size() != parId.size() || new HashSet<>(ids).size() != ids.size() || !parId.keySet().containsAll(ids)) {
            throw new RegleMetierException("La liste doit contenir chaque sponsor une seule fois");
        }
        for (int i = 0; i < ids.size(); i++) {
            parId.get(ids.get(i)).deplacer((i + 1) * 10);
        }
        auditService.enregistrer(ActionAudit.SPONSOR_MODIFIE, acteurId, acteur, "SPONSOR", null,
                ResultatAudit.SUCCES, "Ordre d'affichage des sponsors mis à jour", "ordre=" + ids);
        return lister();
    }

    /**
     * Identifie le format réel du fichier par sa signature binaire (le nom et le type annoncé ne comptent pas).
     * Seuls PNG, JPEG et WebP sont acceptés : le SVG est refusé car il peut contenir du script.
     */
    public static String detecterTypeImage(byte[] c) {
        if (c == null || c.length < 16) {
            throw new RegleMetierException("Fichier vide ou illisible");
        }
        if (c.length > TAILLE_MAX_LOGO) {
            throw new RegleMetierException("Logo trop volumineux (512 Ko maximum)");
        }
        if (commencePar(c, 0, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)) {
            return "image/png";
        }
        if (commencePar(c, 0, 0xFF, 0xD8, 0xFF)) {
            return "image/jpeg";
        }
        if (commencePar(c, 0, 'R', 'I', 'F', 'F') && commencePar(c, 8, 'W', 'E', 'B', 'P')) {
            return "image/webp";
        }
        throw new RegleMetierException("Format non accepté : importez un logo PNG, JPEG ou WebP");
    }

    private static boolean commencePar(byte[] c, int decalage, int... signature) {
        if (c.length < decalage + signature.length) {
            return false;
        }
        int[] lu = new int[signature.length];
        for (int i = 0; i < signature.length; i++) {
            lu[i] = c[decalage + i] & 0xFF;
        }
        return Arrays.equals(lu, signature);
    }

    private Sponsor trouver(UUID id) {
        return sponsors.findById(id).orElseThrow(() -> new RessourceIntrouvableException("Sponsor introuvable"));
    }

    private void tracer(ActionAudit action, String acteurId, String acteur, Sponsor s, String resume) {
        auditService.enregistrer(action, acteurId, acteur, "SPONSOR", s.getId().toString(), ResultatAudit.SUCCES,
                resume, "nom=" + s.getNom() + ", niveau=" + s.getNiveau() + ", actif=" + s.isActif()
                        + ", periode=" + s.getDateDebut() + ".." + s.getDateFin()
                        + ", site=" + s.getSiteWeb());
    }

    private SponsorAdminVue versVueAdmin(Sponsor s) {
        return new SponsorAdminVue(s.getId(), s.getNom(), s.getDescription(), s.getSiteWeb(), s.getNiveau(),
                s.getOrdre(), s.isActif(), s.getDateDebut(), s.getDateFin(), s.logoUrl(),
                s.estVisible(LocalDate.now(horloge)), s.getCreatedAt());
    }
}
