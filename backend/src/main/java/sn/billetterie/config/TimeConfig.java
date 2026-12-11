package sn.billetterie.config;

import java.time.Clock;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class TimeConfig {

    /** Horloge injectable (UTC) : rend l'expiration testable. */
    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }
}
