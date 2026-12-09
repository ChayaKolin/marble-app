package com.kostone.marble.config;

import com.kostone.marble.domain.user.User;
import com.kostone.marble.domain.user.UserRepository;
import com.kostone.marble.domain.user.UserRole;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Seeds initial users when running with the 'local' profile.
 * Only runs if no users exist — safe to restart without duplicates.
 *
 * Default credentials:
 *   Consultant : username=consultant  password=ykyk9898
 *   Hotman     : username=hotman      password=admin123
 */
@Component
@Profile("local")
@RequiredArgsConstructor
@Slf4j
public class LocalDataInitializer implements CommandLineRunner {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbcTemplate;

    @Override
    public void run(String... args) {
        User consultant = userRepository.findByUsername("consultant").orElseGet(User::new);
        consultant.setUsername("consultant");
        consultant.setFullName("יועץ ראשי");
        consultant.setPasswordHash(passwordEncoder.encode("ykyk9898"));
        consultant.setRole(UserRole.SUPER_ADMIN_OWNER);
        consultant.setPhoneNumber("+972500000001");
        userRepository.save(consultant);

        User hotman = userRepository.findByUsername("hotman").orElseGet(User::new);
        hotman.setUsername("hotman");
        hotman.setFullName("מנהל מפעל");
        hotman.setPasswordHash(passwordEncoder.encode("admin123"));
        hotman.setRole(UserRole.FACTORY_MANAGER);
        hotman.setPhoneNumber("+972500000002");
        userRepository.save(hotman);

        log.info("=======================================================");
        log.info("  Local dev users synchronized:");
        log.info("  Consultant → username: consultant  password: ykyk9898");
        log.info("  Hotman     → username: hotman      password: admin123");
        log.info("=======================================================");

        // Keep the local H2 order status constraint in sync with all lifecycle statuses
        jdbcTemplate.execute("ALTER TABLE orders DROP CONSTRAINT IF EXISTS CONSTRAINT_8B");
        jdbcTemplate.execute("ALTER TABLE orders ADD CONSTRAINT CONSTRAINT_8B CHECK(status IN ('QUOTATION','CLOSED_AWAITING_MEASUREMENT','REVIEWING_LAYOUT','PRODUCTION','AWAITING_INSTALLATION','AWAITING_CUSTOMER_APPROVAL','PENDING_REPAIR','COMPLETED','ARCHIVED'))");
        jdbcTemplate.execute("ALTER TABLE orders ALTER COLUMN total_gross_amount DROP NOT NULL");
    }
}
