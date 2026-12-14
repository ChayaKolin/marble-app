package com.kostone.marble.service.auth;

import com.kostone.marble.domain.auth.CustomerPortalToken;
import com.kostone.marble.domain.auth.CustomerPortalTokenRepository;
import com.kostone.marble.domain.customer.Customer;
import com.kostone.marble.domain.customer.CustomerRepository;
import com.kostone.marble.dto.auth.PortalAuthRequest;
import com.kostone.marble.security.JwtUtil;
import com.kostone.marble.service.notification.NotificationPort;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;

@Service
@RequiredArgsConstructor
public class PortalAuthService {

    private static final int TOKEN_BYTES = 32;
    private static final long TOKEN_TTL_HOURS = 7 * 24; // 7 days — link stays valid until customer signs

    private final CustomerRepository customerRepository;
    private final CustomerPortalTokenRepository tokenRepository;
    private final JwtUtil jwtUtil;
    private final NotificationPort notificationPort;
    private final SecureRandom secureRandom = new SecureRandom();

    @Value("${app.base-url:http://localhost:5173}")
    private String baseUrl;

    /** Reuses the active portal link or creates one, then delivers it through the requested channel. */
    @Transactional
    public PortalAccessResult requestPortalAccess(PortalAuthRequest request) {
        Customer customer = customerRepository.findByIdAndDeletedAtIsNull(request.customerId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer not found"));

        String magicLink = getOrCreateLink(customer.getId(), request.channel());

        boolean delivered;
        try {
            delivered = "WHATSAPP".equals(request.channel())
                    ? notificationPort.sendMagicLinkWhatsApp(customer.getPhoneNumber(), customer.getFullName(), magicLink)
                    : notificationPort.sendMagicLinkEmail(customer.getEmailAddress(), customer.getFullName(), magicLink);
        } catch (RuntimeException deliveryFailure) {
            // Keep the generated link available for manual sharing even if the provider throws.
            delivered = false;
        }

        return new PortalAccessResult(magicLink, delivered);
    }

    /** Result of a magic-link request: the link itself, and whether delivery succeeded. */
    public record PortalAccessResult(String portalUrl, boolean delivered) {}

    /**
     * Issues a reusable magic-link token for the given customer and returns the
     * portal URL. Existing unexpired links remain valid; each can be opened multiple times.
     * Used by request, layout upload, and preview flows.
     */
    @Transactional
    public String issueMagicLink(Customer customer, String channel) {
        // Generate a cryptographically secure random token.
        byte[] rawBytes = new byte[TOKEN_BYTES];
        secureRandom.nextBytes(rawBytes);
        String plainToken = Base64.getUrlEncoder().withoutPadding().encodeToString(rawBytes);
        String tokenHash = sha256Hex(plainToken);

        OffsetDateTime expiresAt = OffsetDateTime.now().plusHours(TOKEN_TTL_HOURS);
        String portalUrl = baseUrl + "/portal/auth?token=" + plainToken;

        CustomerPortalToken token = new CustomerPortalToken();
        token.setCustomer(customer);
        token.setTokenHash(tokenHash);
        token.setDeliveryChannel(channel);
        token.setExpiresAt(expiresAt);
        token.setPortalUrl(portalUrl);
        tokenRepository.save(token);

        return portalUrl;
    }

    /**
     * Validates a plain token by hash and expiry. Verification does not consume
     * the token, so the same link can be opened repeatedly until it expires.
     * Any verification failure returns a generic 401.
     */
    @Transactional
    public String verifyToken(String plainToken) {
        String hash = sha256Hex(plainToken);

        CustomerPortalToken token = tokenRepository.findByTokenHash(hash)
                .filter(CustomerPortalToken::isValid)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));

        // Token is NOT marked used here — the same link can be reopened repeatedly
        // until its expiry time; issuing another link does not invalidate it.
        return jwtUtil.issueCustomerToken(token.getCustomer().getId());
    }

    /** Returns the currently active portal URL for a customer, if one exists. */
    @Transactional(readOnly = true)
    public java.util.Optional<String> getCurrentLink(java.util.UUID customerId) {
        return tokenRepository.findActiveByCustomerId(customerId, OffsetDateTime.now())
                .map(CustomerPortalToken::getPortalUrl);
    }

    /** Reuses an active portal link or issues a fresh one without sending a notification. */
    @Transactional
    public String getOrCreateLink(java.util.UUID customerId) {
        return getOrCreateLink(customerId, "MANUAL");
    }

    @Transactional
    public String getOrCreateLink(java.util.UUID customerId, String channel) {
        return getCurrentLink(customerId).orElseGet(() -> {
            Customer customer = customerRepository.findByIdAndDeletedAtIsNull(customerId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer not found"));
            return issueMagicLink(customer, channel);
        });
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }
}
