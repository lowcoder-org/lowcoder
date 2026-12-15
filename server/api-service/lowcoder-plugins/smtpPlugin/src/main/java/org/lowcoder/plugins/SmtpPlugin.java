package org.lowcoder.plugins;

import static jakarta.mail.Message.RecipientType.BCC;
import static jakarta.mail.Message.RecipientType.CC;
import static jakarta.mail.Message.RecipientType.TO;
import static org.apache.commons.collections4.MapUtils.getString;
import static org.apache.commons.lang3.ArrayUtils.isNotEmpty;
import static org.apache.commons.lang3.StringUtils.isBlank;
import static org.lowcoder.sdk.exception.PluginCommonError.DATASOURCE_ARGUMENT_ERROR;
import static org.lowcoder.sdk.exception.PluginCommonError.QUERY_ARGUMENT_ERROR;
import static org.lowcoder.sdk.exception.PluginCommonError.QUERY_EXECUTION_ERROR;
import static org.lowcoder.sdk.plugin.common.QueryExecutionUtils.querySharedScheduler;
import static org.lowcoder.sdk.util.ExceptionUtils.ofPluginException;
import static org.lowcoder.sdk.util.JsonUtils.fromJson;
import static org.lowcoder.sdk.util.JsonUtils.fromJsonList;
import static org.lowcoder.sdk.util.JsonUtils.toJson;
import static org.lowcoder.sdk.util.MustacheHelper.renderMustacheArrayJsonString;
import static org.lowcoder.sdk.util.MustacheHelper.renderMustacheJson;
import static org.lowcoder.sdk.util.MustacheHelper.renderMustacheString;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Base64.Decoder;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.stream.Stream;

import jakarta.activation.DataHandler;
import jakarta.annotation.Nonnull;
import jakarta.mail.Authenticator;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.PasswordAuthentication;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.util.ByteArrayDataSource;

import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.lang3.StringUtils;
import org.lowcoder.plugins.SmtpQueryExecutionContext.Attachment;
import org.lowcoder.sdk.exception.PluginException;
import org.lowcoder.sdk.models.DatasourceTestResult;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.plugin.common.DatasourceQueryEngine;
import org.lowcoder.sdk.query.QueryVisitorContext;
import org.lowcoder.sdk.util.JsonUtils;
import org.pf4j.Extension;
import org.pf4j.Plugin;
import org.pf4j.PluginWrapper;

import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Mono;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

public class SmtpPlugin extends Plugin {

    public SmtpPlugin(PluginWrapper wrapper) {
        super(wrapper);
    }

    @Slf4j
    @Extension
    public static class SmtpEngine implements DatasourceQueryEngine<SmtpDatasourceConfig, Session, SmtpQueryExecutionContext> {

        private static final int DEFAULT_PORT = 25;
        /** How a rendered address field that is a JSON string (the renderer writes text as a JSON text node) starts. */
        private static final String JSON_STRING_START = "\"";
        /** The charset of the subject, the body and the attachment file names of every mail. */
        private static final String MAIL_CHARSET = StandardCharsets.UTF_8.name();
        /** The body is HTML (text/html). */
        private static final String HTML_SUBTYPE = "html";

        static final String PROTOCOL_PROPERTY = "mail.transport.protocol";
        static final String HOST_PROPERTY = "mail.smtp.host";
        static final String PORT_PROPERTY = "mail.smtp.port";
        static final String AUTH_PROPERTY = "mail.smtp.auth";
        static final String USERNAME_PROPERTY = "mail.smtp.username";
        static final String STARTTLS_ENABLE_PROPERTY = "mail.smtp.starttls.enable";
        static final String STARTTLS_REQUIRED_PROPERTY = "mail.smtp.starttls.required";
        static final String SSL_ENABLE_PROPERTY = "mail.smtp.ssl.enable";
        static final String SSL_PROTOCOLS_PROPERTY = "mail.smtp.ssl.protocols";
        static final String SSL_CHECK_SERVER_IDENTITY_PROPERTY = "mail.smtp.ssl.checkserveridentity";
        /** JavaMail's trust setting: the hosts whose certificate is accepted without a check; {@link #TRUST_ALL_HOSTS} is every host. */
        static final String SSL_TRUST_PROPERTY = "mail.smtp.ssl.trust";
        static final String TRUST_ALL_HOSTS = "*";
        private static final String SMTP_PROTOCOL = "smtp";
        private static final String TLS_PROTOCOL = "TLSv1.2";
        private static final String ENABLED = "true";
        private static final String DISABLED = "false";
        static final String INVALID_TLS_MODE_KEY = "INVALID_SMTP_TLS_MODE";

        /**
         * The JavaMail session properties of a data source; its {@link SmtpTlsMode} decides how TLS is used.
         * <p>With {@link SmtpDatasourceConfig#trustsAllCertificates()} the server's certificate is accepted whatever it is, in all
         * three modes ({@code mail.smtp.ssl.trust=*}: JavaMail then builds its own trust-all socket factory, and the JVM's default TLS
         * context is untouched). Without it the JDK's default trust decides, as it always did. Limit: JavaMail reads the trust setting
         * only after the {@code mail.smtp.ssl.socketFactory*} and {@code mail.smtp.socketFactory*} properties, so the option works
         * only while this method sets none of them.
         */
        static Properties sessionProperties(SmtpDatasourceConfig config) {
            Properties prop = new Properties();
            prop.put(PROTOCOL_PROPERTY, SMTP_PROTOCOL);
            prop.put(HOST_PROPERTY, config.getHost());
            prop.put(PORT_PROPERTY, config.getPort() <= 0 ? DEFAULT_PORT : config.getPort());
            prop.put(AUTH_PROPERTY, config.getUsername() != null); // BF-125: no user name, no AUTH
            java.util.Optional.ofNullable(config.getUsername()).ifPresent(user -> prop.put(USERNAME_PROPERTY, user)); // Properties refuses null
            prop.put(SSL_PROTOCOLS_PROPERTY, TLS_PROTOCOL);
            prop.put(SSL_CHECK_SERVER_IDENTITY_PROPERTY, false);
            switch (config.getTlsModeOrDefault()) {
                case STARTTLS -> prop.put(STARTTLS_ENABLE_PROPERTY, ENABLED);
                case STARTTLS_REQUIRED -> {
                    prop.put(STARTTLS_ENABLE_PROPERTY, ENABLED);
                    prop.put(STARTTLS_REQUIRED_PROPERTY, ENABLED);
                }
                case SSL_TLS -> {
                    prop.put(SSL_ENABLE_PROPERTY, ENABLED);
                    prop.put(STARTTLS_ENABLE_PROPERTY, DISABLED);
                }
            }
            if (config.trustsAllCertificates()) {
                prop.put(SSL_TRUST_PROPERTY, TRUST_ALL_HOSTS);
            }
            return prop;
        }

        /**
         * session is thread-safe and can be reused
         * <a href="https://stackoverflow.com/question">...</a>s/12732584/threadsafety-in-javamail
         */
        @Override
        public Mono<Session> createConnection(SmtpDatasourceConfig connectionConfig) {

            Properties prop = sessionProperties(connectionConfig);

            return Mono.fromSupplier(() ->
                            // blocked call
                            Session.getInstance(prop, new Authenticator() {
                                @Override
                                protected PasswordAuthentication getPasswordAuthentication() {
                                    return new PasswordAuthentication(connectionConfig.getUsername(), connectionConfig.getPassword());
                                }
                            }))
                    .subscribeOn(querySharedScheduler());
        }

        /**
         * Nothing to close: a {@link Session} holds no connection. {@code executeQuery} sends with {@code Transport.send}, which
         * opens and closes its own transport, and {@code testConnection} closes the transport it connects (BF-126: this closed
         * {@code session.getTransport()}, a new transport on every call that was never connected, and the connected one was
         * left open).
         */
        @Override
        public Mono<Void> destroyConnection(Session session) {
            return Mono.empty();
        }

        @Override
        public Mono<DatasourceTestResult> testConnection(SmtpDatasourceConfig connectionConfig) {
            return doCreateConnection(connectionConfig)
                    .map(session -> {
                        try {
                            // BF-126: the transport that is connected is the one that is closed
                            Transport transport = session.getTransport();
                            try {
                                if (connectionConfig.getUsername() != null) {
                                    transport.connect(connectionConfig.getUsername(), connectionConfig.getPassword());
                                } else {
                                    transport.connect();
                                }
                                return DatasourceTestResult.testSuccess();
                            } finally {
                                closeQuietly(transport);
                            }
                        } catch (MessagingException e) {
                            log.debug("SmtpPlugin.testConnection() failed!", e);
                            return DatasourceTestResult.testFail(e);
                        }
                    })
                    .onErrorResume(throwable -> Mono.just(DatasourceTestResult.testFail(throwable)))
                    .subscribeOn(querySharedScheduler());
        }

        /** Closes a transport the test connected; a failure to close does not change the test's answer, it is logged. */
        static void closeQuietly(Transport transport) {
            if (!transport.isConnected()) {
                return;
            }
            try {
                transport.close();
            } catch (MessagingException e) {
                log.debug("SmtpPlugin: closing the tested transport failed", e);
            }
        }

        @Nonnull
        @Override
        public SmtpDatasourceConfig resolveConfig(Map<String, Object> configMap) {
            SmtpDatasourceConfig result = JsonUtils.fromJson(toJson(configMap), SmtpDatasourceConfig.class);
            if (result == null) {
                throw ofPluginException(DATASOURCE_ARGUMENT_ERROR, "INVALID_SMTP_CONFIG");
            }
            return result;
        }

        @Override
        public Set<String> validateConfig(SmtpDatasourceConfig connectionConfig) {
            Set<String> invalids = new HashSet<>();
            if (isBlank(connectionConfig.getHost())) {
                invalids.add("HOST_EMPTY");
            }
            if (connectionConfig.getPort() < 0) {
                invalids.add("INVALID_PORT");
            }
            if (SmtpTlsMode.fromConfigValue(connectionConfig.getTlsMode()).isEmpty()) {
                invalids.add(INVALID_TLS_MODE_KEY);
            }
            return invalids;
        }

        @Override
        public SmtpQueryExecutionContext buildQueryExecutionContext(SmtpDatasourceConfig datasourceConfig, Map<String, Object> queryConfig,
                Map<String, Object> requestParams, QueryVisitorContext queryVisitorContext) {
            return SmtpQueryExecutionContext.builder()
                    .from(renderAsStringAndParse(getString(queryConfig, "from"), requestParams)[0])
                    .to(renderAsArrayAndParse(getString(queryConfig, "to"), requestParams))
                    .cc(renderAsArrayAndParse(getString(queryConfig, "cc", ""), requestParams))
                    .bcc(renderAsArrayAndParse(getString(queryConfig, "bcc", ""), requestParams))
                    .replyTo(renderAsArrayAndParse(getString(queryConfig, "replyTo", ""), requestParams))
                    .subject(renderMustacheString(getString(queryConfig, "subject"), requestParams))
                    .content(renderMustacheString(getString(queryConfig, "content", ""), requestParams))
                    .attachments(attachmentsOf(getString(queryConfig, "attachments", ""), template -> renderMustacheJson(template, requestParams), rendered -> {
                        JsonMapper mapper = JsonUtils.getObjectMapper();
                        try {
                            return mapper.treeToValue(rendered, mapper.getTypeFactory().constructCollectionType(List.class, Attachment.class));
                        } catch (JacksonException e) {
                            log.error("the rendered attachments are not a list of attachments", e);
                            return null;
                        }
                    }))
                    .build();
        }

        private InternetAddress[] renderAsStringAndParse(String template, Map<String, Object> paramMap) {
            if (StringUtils.isBlank(template)) {
                return new InternetAddress[0];
            }
            String rendered = renderMustacheString(template, paramMap);
            return parse(List.of(rendered));
        }

        private InternetAddress[] renderAsArrayAndParse(String template, Map<String, Object> paramMap) {
            if (StringUtils.isBlank(template)) {
                return new InternetAddress[0];
            }
            String rendered = renderMustacheArrayJsonString(template, paramMap);
            // NEW-36 (GitHub #1491): text, or a parameter holding text, renders to a JSON string, not an array; it is one
            // address list (comma-separated, as InternetAddress.parse reads it), as the "from" field is read
            if (rendered.startsWith(JSON_STRING_START)) {
                return parse(List.of(fromJson(rendered, String.class)));
            }
            List<String> addresses = fromJsonList(rendered, String.class);
            return parse(addresses);
        }

        private InternetAddress[] parse(List<String> internetAddresses) {
            if (CollectionUtils.isEmpty(internetAddresses)) {
                return new InternetAddress[0];
            }
            return internetAddresses.stream()
                    .map(s -> {
                        try {
                            return InternetAddress.parse(s);
                        } catch (AddressException e) {
                            throw new PluginException(QUERY_ARGUMENT_ERROR, "QUERY_ARGUMENT_ERROR", e.getMessage());
                        }
                    })
                    .flatMap(Stream::of)
                    .toList()
                    .toArray(new InternetAddress[0]);
        }

        /**
         * The attachments the query names (NEW-107). None (null) when the template is absent or blank, decided before rendering
         * because a blank template renders to {@code {}}, or when it renders to JSON {@code null} (the literal, or a parameter that
         * is missing or null). The list when the rendered JSON reads as an array of attachments, an empty one included. The rendered
         * tree is read as it is, not written out and parsed again, so a content may be longer than JsonUtils reads from text.
         * Anything else is a PluginException QUERY_ARGUMENT_ERROR naming {@code ATTACHMENTS_NOT_A_LIST}, thrown before any mail is
         * built; before, the mail was sent without attachments. The render and the read are passed in so that both JSON calls stay
         * in {@code buildQueryExecutionContext}, the member their JSON boundary rows key.
         * <p>
         * Limits: the message does not say what was given instead and never includes the value; a single attachment object is
         * refused, not read as a list of one; a JSON string, the empty string included, is refused, unlike an address field's; a
         * value that is refused still logs the read's error once; the elements are checked later, by
         * {@code decodedContentOf}.
         */
        private static List<Attachment> attachmentsOf(String template, java.util.function.Function<String, JsonNode> render,
                java.util.function.Function<JsonNode, List<Attachment>> read) {
            if (isBlank(template)) {
                return null;
            }
            JsonNode rendered = render.apply(template);
            if (rendered.isNull()) {
                return null;
            }
            List<Attachment> attachments = read.apply(rendered);
            if (attachments == null) {
                throw new PluginException(QUERY_ARGUMENT_ERROR, "QUERY_ARGUMENT_ERROR", ATTACHMENTS_NOT_A_LIST);
            }
            return attachments;
        }

        @Override
        public Mono<QueryExecutionResult> executeQuery(Session session, SmtpQueryExecutionContext queryExecutionContext) {
            return Mono.fromSupplier(() -> {
                        try {
                            Transport.send(buildMessage(session, queryExecutionContext));
                            return QueryExecutionResult.success(null);
                        } catch (MessagingException e) {
                            return QueryExecutionResult.error(QUERY_EXECUTION_ERROR, "QUERY_EXECUTION_ERROR", e.getMessage());
                        }
                    })
                    .subscribeOn(querySharedScheduler());
        }

        private Message buildMessage(Session session, SmtpQueryExecutionContext context) throws MessagingException {
            MimeMessage message = new MimeMessage(session);

            message.setFrom(context.getFrom());
            message.setReplyTo(context.getReplyTo());
            message.setRecipients(TO, context.getTo());
            if (isNotEmpty(context.getCc())) {
                message.setRecipients(CC, context.getCc());
            }
            if (isNotEmpty(context.getBcc())) {
                message.setRecipients(BCC, context.getBcc());
            }
            // GH-01 (GitHub #727) and BF-149: subject and body in UTF-8, named in their headers; without a charset the subject
            // took the JVM's default charset and the HTML body single-byte text, so letters such as ğ ş ı arrived as "?"
            message.setSubject(context.getSubject(), MAIL_CHARSET);

            Multipart multipart = new MimeMultipart();
            MimeBodyPart contentPart = new MimeBodyPart();
            contentPart.setText(context.getContent(), MAIL_CHARSET, HTML_SUBTYPE);
            multipart.addBodyPart(contentPart);
            if (CollectionUtils.isNotEmpty(context.getAttachments())) {
                int position = 0;
                for (Attachment attachment : context.getAttachments()) {
                    position++;
                    MimeBodyPart attachmentPart = new AttachmentPart(
                            new DataHandler(new ByteArrayDataSource(decodedContentOf(attachment, position), attachment.contentType())),
                            attachment.name());
                    multipart.addBodyPart(attachmentPart);
                }
            }
            message.setContent(multipart);
            return message;
        }

        static final String ATTACHMENT_MISSING = "attachment %d is missing";
        static final String ATTACHMENT_WITHOUT_NAME = "attachment %d has no name";
        static final String ATTACHMENT_WITHOUT_CONTENT = "attachment %d has no content";
        static final String ATTACHMENT_CONTENT_NOT_BASE64 = "attachment %d: the content is not Base64";
        static final String ATTACHMENTS_NOT_A_LIST = "the attachments are not a JSON list of attachments";

        /**
         * The decoded content of the attachment at {@code position} (1-based), or a MessagingException naming what is missing
         * (NEW-98: these failed with a NullPointerException or an IllegalArgumentException outside {@code executeQuery}'s
         * error result). The messages never include the content. Limits: an empty name is not refused; {@code contentType}
         * is not checked; a {@code text/*} type without a {@code charset} parameter is labelled with the charset Jakarta Mail
         * guesses ({@code us-ascii} for 7-bit bytes, else its default), not the file's (NEW-97); a {@code charset} given in
         * {@code contentType} is kept.
         */
        private static byte[] decodedContentOf(Attachment attachment, int position) throws MessagingException {
            if (attachment == null) {
                throw new MessagingException(String.format(ATTACHMENT_MISSING, position));
            }
            if (attachment.name() == null) {
                throw new MessagingException(String.format(ATTACHMENT_WITHOUT_NAME, position));
            }
            if (attachment.content() == null) {
                throw new MessagingException(String.format(ATTACHMENT_WITHOUT_CONTENT, position));
            }
            Decoder decoder = Base64.getDecoder();
            try {
                return decoder.decode(attachment.content());
            } catch (IllegalArgumentException e) {
                throw new MessagingException(String.format(ATTACHMENT_CONTENT_NOT_BASE64, position), e);
            }
        }

        /**
         * An attachment whose file name is sent as UTF-8 (RFC 2231 {@code filename*=UTF-8''...}, the same in the Content-Type
         * {@code name}), whatever Jakarta Mail's default charset (GH-01; {@code setFileName} used that charset, so names
         * arrived with "?" wherever it was not UTF-8). Limits: only while {@code mail.mime.encodeparameters} and, for
         * {@code name}, {@code mail.mime.setcontenttypefilename} keep their default true; an ASCII name is sent unencoded, as
         * before; a null name is refused before, by {@code decodedContentOf}; a reader without RFC 2231 shows the
         * encoded form.
         */
        static final class AttachmentPart extends MimeBodyPart {
            private static final String CONTENT_DISPOSITION_HEADER = "Content-Disposition";
            private static final String CONTENT_TYPE_HEADER = "Content-Type";
            private static final String FILENAME_PARAMETER = "filename";
            private static final String NAME_PARAMETER = "name";

            private final String fileName;

            AttachmentPart(DataHandler content, String fileName) throws MessagingException {
                this.fileName = fileName;
                setDataHandler(content);
                jakarta.mail.internet.ParameterList parameters = new jakarta.mail.internet.ParameterList();
                parameters.set(FILENAME_PARAMETER, fileName, MAIL_CHARSET);
                setHeader(CONTENT_DISPOSITION_HEADER, new jakarta.mail.internet.ContentDisposition(Part.ATTACHMENT, parameters).toString());
            }

            /** Jakarta Mail sets the Content-Type {@code name} here, with its default charset; it is set again as UTF-8. */
            @Override
            protected void updateHeaders() throws MessagingException {
                super.updateHeaders();
                jakarta.mail.internet.ContentType type = new jakarta.mail.internet.ContentType(getContentType());
                jakarta.mail.internet.ParameterList parameters = type.getParameterList();
                if (parameters != null && parameters.get(NAME_PARAMETER) != null) {
                    parameters.set(NAME_PARAMETER, fileName, MAIL_CHARSET);
                    setHeader(CONTENT_TYPE_HEADER, type.toString());
                }
            }
        }
    }
}
