package sn.billetterie.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

import sn.billetterie.web.exception.RegleMetierException;

class SponsorLogoValidationTest {

    private static byte[] avecEntete(int taille, int... entete) {
        byte[] b = new byte[taille];
        for (int i = 0; i < entete.length; i++) {
            b[i] = (byte) entete[i];
        }
        return b;
    }

    @Test
    void reconnaitPngJpegEtWebpParLeurSignature() {
        assertEquals("image/png", SponsorService.detecterTypeImage(
                avecEntete(64, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)));
        assertEquals("image/jpeg", SponsorService.detecterTypeImage(avecEntete(64, 0xFF, 0xD8, 0xFF, 0xE0)));
        assertEquals("image/webp", SponsorService.detecterTypeImage(
                avecEntete(64, 'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P')));
    }

    @Test
    void refuseLeSvgMemeDeguise() {
        byte[] svg = "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
                .getBytes(StandardCharsets.UTF_8);
        assertThrows(RegleMetierException.class, () -> SponsorService.detecterTypeImage(svg));
    }

    @Test
    void refuseLesFichiersVidesOuTropLourds() {
        assertThrows(RegleMetierException.class, () -> SponsorService.detecterTypeImage(new byte[4]));
        assertThrows(RegleMetierException.class, () -> SponsorService.detecterTypeImage(
                avecEntete(SponsorService.TAILLE_MAX_LOGO + 1, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)));
    }
}
