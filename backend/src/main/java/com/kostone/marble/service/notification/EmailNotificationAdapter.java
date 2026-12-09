package com.kostone.marble.service.notification;

import jakarta.mail.internet.MimeMessage;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;
import sendinblue.ApiClient;
import sendinblue.Configuration;
import sendinblue.auth.ApiKeyAuth;
import sibApi.TransactionalEmailsApi;
import sibModel.SendSmtpEmail;
import sibModel.SendSmtpEmailSender;
import sibModel.SendSmtpEmailTo;

import java.util.Collections;

@Component("emailNotificationAdapter")
@Slf4j
public class EmailNotificationAdapter {

    @Value("${BREVO_API_KEY:}")
    private String apiKey;

    @Value("${KOSTONE_SYSTEM_EMAIL:kostonemarble@gmail.com}")
    private String fromAddress;

    @Value("${spring.mail.password:${KOSTONE_EMAIL_PASSWORD:}}")
    private String smtpPassword;

    private final JavaMailSender mailSender;

    public EmailNotificationAdapter(JavaMailSender mailSender) {
        this.mailSender = mailSender;
    }

    public boolean send(String to, String subject, String body) {
        try {
            if (apiKey != null && !apiKey.isBlank()) {
                sendUsingBrevo(to, subject, body);
            } else if (smtpPassword != null && !smtpPassword.isBlank()) {
                sendUsingGmail(to, subject, body);
            } else {
                throw new IllegalStateException("Email provider is not configured (missing BREVO_API_KEY or KOSTONE_EMAIL_PASSWORD)");
            }
            return true;
        } catch (Exception e) {
            log.error("Failed to send email to {}: {}", to, e.getMessage());
            return false;
        }
    }

    private void sendUsingBrevo(String to, String subject, String body) throws Exception {
        ApiClient defaultClient = Configuration.getDefaultApiClient();
        ApiKeyAuth apiKeyAuth = (ApiKeyAuth) defaultClient.getAuthentication("api-key");
        apiKeyAuth.setApiKey(apiKey);

        TransactionalEmailsApi api = new TransactionalEmailsApi();
        SendSmtpEmail sendSmtpEmail = new SendSmtpEmail();

        sendSmtpEmail.setSender(new SendSmtpEmailSender().email(fromAddress));
        sendSmtpEmail.setTo(Collections.singletonList(new SendSmtpEmailTo().email(to)));
        sendSmtpEmail.setSubject(subject);
        sendSmtpEmail.setHtmlContent(body);

        api.sendTransacEmail(sendSmtpEmail);
        log.info("Email sent successfully to {} using Brevo", to);
    }

    private void sendUsingGmail(String to, String subject, String body) throws Exception {
        MimeMessage mimeMessage = mailSender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(mimeMessage, true);

        helper.setFrom(fromAddress);
        helper.setTo(to);
        helper.setSubject(subject);
        helper.setText(body, true);

        mailSender.send(mimeMessage);
        log.info("Email sent successfully to {} using Gmail SMTP", to);
    }
}
