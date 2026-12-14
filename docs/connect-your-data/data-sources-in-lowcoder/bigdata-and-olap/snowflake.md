# Snowflake

Snowflake is a cloud-based data warehousing platform that provides scalable and flexible solutions for storing, processing, and analyzing large volumes of data.

## Prerequisites

* Get Snowflake database connection parameters from the database owner.
* Refer to IP allowlist to add IP addresses of Lowcoder to your allowlist (if needed).

## Connect to Snowflake data source

Follow the steps below:

1. Create a new data source in two ways. Note that this permission is restricted to workspace admins and developers.
   * Navigate to the **Data Sources** tab on [Lowcoder Homepage](https://lowcoder.dev) and click **New data source**.
   * When creating a new query in the app editor, click **+ New** > **+ New data source**.
2. Select **Database** > **Snowflake** as the data source type.
3. Set its name and configure general settings, including account identifier, and database. You can also set schema, warehouse, user name, password, and so on. To sign in with a key pair instead of a password, see [Key pair authentication](#key-pair-authentication).
4. (Optional) Click **Test connection** to check whether the new data source is successfully connected.
5. Click **Save**, and it will be saved to your data source library.

## Key pair authentication

Use this when your Snowflake account requires key pair (JWT) login, for example because it enforces MFA.

1. Register the public key for your Snowflake user (`ALTER USER ... SET RSA_PUBLIC_KEY=...`).
2. In the data source form, set **Authentication** to **Key pair**. The **Password** field is replaced by **Private key** and **Passphrase**.
3. Enter the **User name** (required in this mode), paste the **Private key**, and enter the **Passphrase** if the key is encrypted.
4. Click **Test connection**, then **Save**.

### Accepted key formats

The key must be an RSA key. Paste it as it is, line breaks included. Lowcoder also repairs a PEM whose line breaks were lost, or written as the literal text `\n`.

* PKCS#8: `-----BEGIN PRIVATE KEY-----`
* Encrypted PKCS#8: `-----BEGIN ENCRYPTED PRIVATE KEY-----`, with its passphrase
* PKCS#1: `-----BEGIN RSA PRIVATE KEY-----`
* The same keys as bare base64 without the header lines, or the base64 of a whole PEM file

Not accepted: encrypted PKCS#1 keys (those with `Proc-Type` / `DEK-Info` lines), non-RSA keys, and keys whose encryption uses scrypt or a very high iteration count.

To convert a legacy or encrypted PKCS#1 key, write it as encrypted PKCS#8:

```bash
openssl pkcs8 -topk8 -v2 aes-256-cbc -in rsa_key.pem -out rsa_key.p8
```

### How the key is stored

* The private key and the passphrase are encrypted at rest and are never returned to the browser. When you edit the data source, the **Private key** field is empty and shows a placeholder; leave it empty to keep the stored key, or paste a new key to replace it.
* Switching a password data source to **Key pair** requires a key. Switching back to **Password** removes the stored key and passphrase.
* A saved key cannot be decrypted if the server's encryption settings changed. The data source is then reported as unreadable and cannot be tested or saved as it is. It recovers in place: edit it and save a new private key with its passphrase, or explicitly switch to **Password** and enter a new password. You do not have to recreate it.

### Limits

* Use the **Private key** field, not **Extra parameters**. The extra parameter `private_key` is not a Snowflake JDBC property and is refused when you save or test the data source.
* In key pair mode, Extra parameters must not contain `password`, `privateKey`, `private_key_file`, `private_key_base64`, `private_key_pwd`, `private_key_file_pwd`, or an `authenticator` other than `snowflake_jwt`.
* The JDBC routes `private_key_file`, `private_key_base64` and `private_key_pwd` still work in **Password** mode, but Extra parameters are stored in plain text and shown to everyone who may manage the data source. Prefer the **Key pair** option.
