package sn.billetterie.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import sn.billetterie.enums.CanalLivraison;
import sn.billetterie.event.BilletsEmisEvent;
import sn.billetterie.exception.RegleMetierException;
import sn.billetterie.utils.JetonInvite;
import sn.billetterie.utils.NumeroWhatsApp;

class AchatInviteTest {

    @Test
    @DisplayName("Numéro WhatsApp : formats sénégalais et internationaux normalisés en E.164")
    void normalisationNumero() {
        assertEquals("+221771234567", NumeroWhatsApp.normaliser("77 123 45 67"));
        assertEquals("+221781234567", NumeroWhatsApp.normaliser("781234567"));
        assertEquals("+221701234567", NumeroWhatsApp.normaliser("00221 70-123-45-67"));
        assertEquals("+221761234567", NumeroWhatsApp.normaliser("+221 76 123 45 67"));
        assertEquals("+221751234567", NumeroWhatsApp.normaliser("221751234567"));
        assertEquals("+33612345678", NumeroWhatsApp.normaliser("+33 6 12 34 56 78"));
    }

    @Test
    @DisplayName("Numéro WhatsApp invalide refusé (422)")
    void numeroInvalide() {
        assertThrows(RegleMetierException.class, () -> NumeroWhatsApp.normaliser(""));
        assertThrows(RegleMetierException.class, () -> NumeroWhatsApp.normaliser("12345"));
        assertThrows(RegleMetierException.class, () -> NumeroWhatsApp.normaliser("77 123 45 6x"));
        assertThrows(RegleMetierException.class, () -> NumeroWhatsApp.normaliser("+0123456789"));
    }

    @Test
    @DisplayName("Numéro et e-mail masqués dans les écrans et journaux")
    void masquage() {
        assertEquals("+221 77 *** ** 67", NumeroWhatsApp.masquer("+221771234567"));
        assertEquals("a***a@exemple.sn", AchatInviteService.masquerEmail("awa@exemple.sn"));
    }

    @Test
    @DisplayName("Jeton invité : 256 bits aléatoires, vérifié par empreinte en temps constant")
    void jeton() {
        String j1 = JetonInvite.generer();
        String j2 = JetonInvite.generer();
        assertEquals(43, j1.length());
        assertNotEquals(j1, j2);
        String empreinte = JetonInvite.empreinte(j1);
        assertEquals(64, empreinte.length());
        assertTrue(JetonInvite.correspond(j1, empreinte));
        assertFalse(JetonInvite.correspond(j2, empreinte));
        assertFalse(JetonInvite.correspond(null, empreinte));
        assertFalse(JetonInvite.correspond(j1, null));
        assertFalse(JetonInvite.correspond("court", empreinte));
    }

    @Test
    @DisplayName("Message WhatsApp : événement, places et lien de retrait des billets")
    void texteWhatsApp() {
        BilletsEmisEvent evt = new BilletsEmisEvent(CanalLivraison.WHATSAPP, null, "+221771234567", "Awa",
                "https://localhost/commande/abc#t=XYZ", "Grand Bal", "Dakar Arena",
                Instant.parse("2027-02-14T20:00:00Z"), new BigDecimal("30000"), List.of());
        String texte = NotificationService.construireTexteWhatsApp(evt);
        assertTrue(texte.contains("Bonjour Awa"));
        assertTrue(texte.contains("*Grand Bal*"));
        assertTrue(texte.contains("https://localhost/commande/abc#t=XYZ"));
        assertTrue(texte.contains("30000 FCFA"));
    }
}
