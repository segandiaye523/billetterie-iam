package sn.billetterie;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling   // expiration automatique des réservations (J2)
@EnableAsync        // envoi d'e-mails asynchrone (J3)
public class BilletterieApplication {

    public static void main(String[] args) {
        SpringApplication.run(BilletterieApplication.class, args);
    }
}
