package org.lowcoder.domain.datasource.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.domain.datasource.model.Datasource;
import org.lowcoder.domain.datasource.model.DatasourceDO;
import org.lowcoder.domain.datasource.service.JsDatasourceHelper;
import org.lowcoder.domain.encryption.EncryptionService;
import org.lowcoder.domain.plugin.service.DatasourceMetaInfoService;
import org.lowcoder.sdk.exception.ServerException;
import org.lowcoder.sdk.plugin.common.sql.SqlBasedDatasourceConnectionConfig;
import org.springframework.test.util.ReflectionTestUtils;

import reactor.core.publisher.Mono;

/**
 * P2 of the Snowflake key-pair plan: {@code DatasourceRepository.save} encrypts the detail config before it stores it. When the
 * encryption of a config with additional secrets fails, the save fails and {@code DatasourceDORepository.save} is never
 * called, so no plaintext secret reaches the store. A config whose secrets could not be decrypted is refused the same way,
 * and an encryption that works is stored (the control).
 *
 * <p>Limits: the repository is real, its collaborators are mocks, and the encryption is a stand-in; the Mongo store and the
 * real cipher are not involved. A config with a password only keeps its old behaviour (its plaintext is stored when
 * encryption fails) and is not asserted here: it is pinned by the SDK's {@code SqlBasedConfigMergeTest}.
 */
class DatasourceRepositoryEncryptFailureTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String ENCRYPTED_PREFIX = "encrypted:";
    private static final String EXTRA_SECRET = "extra-secret-plaintext";
    private static final String ENCRYPT_ERROR = "fail to encrypt datasource secrets";

    /** An SQL config with one additional secret, standing in for a plugin config such as Snowflake's. */
    public static class ExtraSecretConfig extends SqlBasedDatasourceConnectionConfig {

        private String extraSecret;

        public ExtraSecretConfig(String database, String username, String password, String host, Long port, boolean usingSsl,
                String serverTimezone, boolean isReadonly, boolean enableTurnOffPreparedStatement, Map<String, Object> extParams) {
            super(database, username, password, host, port, usingSsl, serverTimezone, isReadonly, enableTurnOffPreparedStatement, extParams);
        }

        @Override
        protected long defaultPort() {
            return 1L;
        }

        @Override
        protected Optional<Runnable> transformAdditionalSecrets(Function<String, String> transform) {
            if (extraSecret == null) {
                return Optional.empty();
            }
            String transformed = transform.apply(extraSecret);
            return Optional.of(() -> extraSecret = transformed);
        }

        public String getExtraSecret() {
            return extraSecret;
        }
    }

    private DatasourceDORepository store;
    private EncryptionService encryptionService;
    private DatasourceRepository repository;

    @BeforeEach
    void repositoryWithMockedCollaborators() {
        store = mock(DatasourceDORepository.class);
        when(store.save(any(DatasourceDO.class))).thenAnswer(call -> Mono.just(call.getArgument(0)));
        JsDatasourceHelper jsDatasourceHelper = mock(JsDatasourceHelper.class);
        when(jsDatasourceHelper.fillPluginDefinition(any(Datasource.class))).thenReturn(Mono.empty());
        encryptionService = mock(EncryptionService.class);
        repository = new DatasourceRepository();
        ReflectionTestUtils.setField(repository, "repository", store);
        ReflectionTestUtils.setField(repository, "jsDatasourceHelper", jsDatasourceHelper);
        ReflectionTestUtils.setField(repository, "encryptionService", encryptionService);
        DatasourceMetaInfoService metaInfoService = mock(DatasourceMetaInfoService.class);
        // the read back that follows a save: a stored config of the stand-in type
        when(metaInfoService.resolveDetailConfig(any(), any())).thenAnswer(call -> config(null));
        ReflectionTestUtils.setField(repository, "datasourceMetaInfoService", metaInfoService);
    }

    private static ExtraSecretConfig config(String extraSecret) {
        ExtraSecretConfig config = new ExtraSecretConfig("db", "user", "password-plaintext", "host", 1L, false, null, false, false, Map.of());
        ReflectionTestUtils.setField(config, "extraSecret", extraSecret);
        return config;
    }

    private static Datasource datasourceOf(ExtraSecretConfig config) {
        Datasource datasource = new Datasource();
        datasource.setName("encrypt-failure");
        datasource.setType("extraSecretType");
        datasource.setDetailConfig(config);
        return datasource;
    }

    @Test
    void whenEncryptingTheAdditionalSecretFailsTheSaveFailsAndNothingIsStored() {
        when(encryptionService.encryptString(any())).thenAnswer(call -> {
            String value = call.getArgument(0);
            if (EXTRA_SECRET.equals(value)) {
                throw new IllegalStateException("cipher down for " + value);
            }
            return ENCRYPTED_PREFIX + value;
        });
        ExtraSecretConfig config = config(EXTRA_SECRET);

        assertThatThrownBy(() -> repository.save(datasourceOf(config)).block(TIMEOUT))
                .isInstanceOf(ServerException.class)
                .hasMessage(ENCRYPT_ERROR);

        verify(store, never()).save(any(DatasourceDO.class));
        assertThat(config.getPassword()).as("the password was not encrypted alone").isEqualTo("password-plaintext");
        assertThat(config.getExtraSecret()).isEqualTo(EXTRA_SECRET);
        System.out.println("[DatasourceRepositoryEncryptFailureTest] additional secret failed: ServerException, DatasourceDORepository.save never called");
    }

    @Test
    void whenEncryptingThePasswordFailsTheSaveFailsAndNothingIsStored() {
        when(encryptionService.encryptString(any())).thenAnswer(call -> {
            String value = call.getArgument(0);
            if ("password-plaintext".equals(value)) {
                throw new IllegalStateException("cipher down for " + value);
            }
            return ENCRYPTED_PREFIX + value;
        });
        ExtraSecretConfig config = config(EXTRA_SECRET);

        assertThatThrownBy(() -> repository.save(datasourceOf(config)).block(TIMEOUT)).isInstanceOf(ServerException.class);

        verify(store, never()).save(any(DatasourceDO.class));
        assertThat(config.getExtraSecret()).as("the additional secret was not encrypted alone").isEqualTo(EXTRA_SECRET);
    }

    @Test
    void aConfigWhoseSecretsCouldNotBeDecryptedIsNotSavedAndNotEncryptedAgain() {
        when(encryptionService.encryptString(any())).thenAnswer(call -> ENCRYPTED_PREFIX + call.getArgument(0));
        ExtraSecretConfig config = config("ciphertext-of-the-key");
        config.doDecrypt(value -> {
            throw new IllegalStateException("bad ciphertext");
        });
        assertThat(config.isSecretsUndecryptable()).isTrue();

        assertThatThrownBy(() -> repository.save(datasourceOf(config)).block(TIMEOUT)).isInstanceOf(ServerException.class).hasMessage(ENCRYPT_ERROR);

        verify(store, never()).save(any(DatasourceDO.class));
        verify(encryptionService, never()).encryptString(any());
    }

    @Test
    void controlWhenEncryptionWorksTheConfigIsStoredEncrypted() {
        when(encryptionService.encryptString(any())).thenAnswer(call -> ENCRYPTED_PREFIX + call.getArgument(0));
        ExtraSecretConfig config = config(EXTRA_SECRET);

        repository.save(datasourceOf(config)).block(TIMEOUT);

        org.mockito.ArgumentCaptor<DatasourceDO> saved = org.mockito.ArgumentCaptor.forClass(DatasourceDO.class);
        verify(store).save(saved.capture());
        Map<String, Object> stored = saved.getValue().getDetailConfig();
        System.out.println("[DatasourceRepositoryEncryptFailureTest] stored config keys " + stored.keySet());
        assertThat(stored.get("password")).isEqualTo(ENCRYPTED_PREFIX + "password-plaintext");
        assertThat(stored.get("extraSecret")).isEqualTo(ENCRYPTED_PREFIX + EXTRA_SECRET);
    }
}
