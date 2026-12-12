package org.lowcoder.plugin.snowflake;

/** How the Snowflake datasource logs in. The names are the values of the {@code authType} field of the datasource config. */
public enum SnowflakeAuthType {
    /** The username and the password. */
    PASSWORD,
    /** The username and an RSA private key: the driver signs a JWT with it (the {@code SNOWFLAKE_JWT} authenticator). */
    KEY_PAIR
}
