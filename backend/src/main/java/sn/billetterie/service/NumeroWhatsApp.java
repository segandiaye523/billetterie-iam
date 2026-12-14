package sn.billetterie.service;

import java.util.regex.Pattern;

import sn.billetterie.web.exception.RegleMetierException;

/** Normalisation des numéros WhatsApp au format international E.164 (+221771234567). */
public final class NumeroWhatsApp {

    private static final Pattern E164 = Pattern.compile("^\\+[1-9][0-9]{7,14}$");
    private static final Pattern MOBILE_SENEGAL = Pattern.compile("^7[05678][0-9]{7}$");

    private NumeroWhatsApp() {
    }

    /**
     * Accepte « 77 123 45 67 », « 771234567 », « 00221771234567 », « +221 77 123 45 67 »
     * ou tout numéro international complet ; renvoie « +221771234567 ».
     */
    public static String normaliser(String saisie) {
        if (saisie == null || saisie.isBlank()) {
            throw new RegleMetierException("Numéro WhatsApp requis");
        }
        String n = saisie.replaceAll("[\\s.\\-()]", "");
        if (n.startsWith("00")) {
            n = "+" + n.substring(2);
        }
        if (MOBILE_SENEGAL.matcher(n).matches()) {
            n = "+221" + n;
        } else if (n.matches("^221[0-9]{9}$")) {
            n = "+" + n;
        }
        if (!E164.matcher(n).matches()) {
            throw new RegleMetierException(
                    "Numéro WhatsApp invalide : saisissez un mobile sénégalais (ex. 77 123 45 67) ou un numéro international (+33…)");
        }
        return n;
    }

    /** « +221771234567 » -> « +221 77 *** ** 67 » (journaux, écrans). */
    public static String masquer(String e164) {
        if (e164 == null || e164.length() < 8) {
            return "***";
        }
        if (e164.startsWith("+221") && e164.length() == 13) {
            return "+221 " + e164.substring(4, 6) + " *** ** " + e164.substring(11);
        }
        return e164.substring(0, 4) + " *** " + e164.substring(e164.length() - 2);
    }
}
