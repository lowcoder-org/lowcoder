package org.lowcoder.sdk.models;

import java.util.function.Function;

public interface DatasourceConnectionConfig {

    DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig detailConfig);

    default DatasourceConnectionConfig doEncrypt(Function<String, String> encryptFunc) {
        return this;
    }

    default DatasourceConnectionConfig doDecrypt(Function<String, String> decryptFunc) {
        return this;
    }

    /**
     * This config as a user who may use the datasource but not manage it receives it: a new object without the values that
     * only managers may read. This config is not changed. Default: this config, for configs whose credentials are all
     * {@code JsonViews.Internal} members. Limits: a config class that keeps a credential in a Public member and does not
     * override this method returns it to users, including an older plugin JAR loaded with a newer SDK; each override states
     * its kept members in its own doc comment.
     */
    default DatasourceConnectionConfig withoutManagerOnlyValues() {
        return this;
    }

}
