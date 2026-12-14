# Security


## Does Lowcoder store data from my data sources?


No, Lowcoder doesn't store any data returned from your APIs or database queries. Only the connection data of your created Datasources are stored. Which parts of it are encrypted is listed under [What is encrypted, and who can read it](#what-is-encrypted-and-who-can-read-it).


Lowcoder only serves as a proxy between the client side and your data sources. When you query your APIs or databases, the Lowcoder server connects to the data source with your credentials, forwards the request, and returns the result data to the browser. During the whole process, Lowcoder doesn't store any data from your requests or responses.


Lowcoder also provides a self-hosted version. You can deploy self-hosted Lowcoder images on your own device, on-premise deployment ensures you have total control over your resources and that your data is securely stored.


## Is it safe to log in to my databases on Lowcoder?


Yes, it is safe for the following reasons:


* Passwords, private keys, certificates and similar secrets of a data source are encrypted with [AES-256 encryption](https://en.wikipedia.org/wiki/Advanced_Encryption_Standard).
* Those encrypted secrets are never sent to the browser. They are only used at the server side (in the API service). When you edit an existing data source, the secret fields are empty; leave them empty to keep the stored value.
* Other connection values are returned only to people who may manage the data source. See the next section.


## What is encrypted, and who can read it


**Encrypted at rest and never returned to the browser:** data source passwords, the private key and passphrase of a Snowflake key pair, service-account keys, client certificates and the secrets of the REST and GraphQL authentication settings.


**Stored without encryption:** header, parameter and body values of REST, GraphQL and plugin data sources, extra connection parameters of SQL data sources, the Elasticsearch connection string, a configured Oracle JDBC URL, and the URL of a REST or GraphQL data source. Do not put a credential into the URL, and prefer the authentication fields over a header where the data source offers them.


**Who receives the unencrypted values:** only users who may manage the data source (its owner and creator, and the administrators of the workspace). Users who may only use the data source can run queries with it, but the data source they receive has empty headers, parameters and extra parameters, no body and no Elasticsearch connection string. The base URL of a REST or GraphQL data source stays visible to them, because the query editor shows it.


The npm registry settings of a workspace, which can contain registry credentials, are returned to workspace administrators only.


## Limits you should know about


* **JavaScript in an app runs in the viewer's browser**, with the viewer's session. JavaScript queries, transformers and custom components can call the Lowcoder API as the viewer and read whatever the viewer may read. There is no sandbox around them. Give edit rights only to people you trust with the sessions of the app's viewers.
* **Build variables are public.** Every `REACT_APP_*` value, `REACT_APP_HOCUSPOCUS_SECRET` included, is compiled into the client bundle and can be read by anyone who loads the page. Do not store a value there that must stay secret.
* **Server logs.** Lowcoder keeps stored data source settings, connection strings and request bodies out of its own log lines, and holds the logging of its database, HTTP and Elasticsearch client libraries at a level that does not print them. Logs written by earlier versions, or with a custom log configuration that raises those levels, can contain such values. Restrict access to them, and rotate the credentials they hold.
* **SMTP data sources and certificates.** An SMTP data source has the option "Trust any server certificate (no verification)", off by default. With it on, the data source accepts any certificate, so it gives no protection against someone who can intercept the connection: they can read the login and the mails. Even with the option off, the host name of the mail server is not checked against its certificate, and the default "STARTTLS (when offered)" mode sends in plain text when the server does not offer STARTTLS. Choose "STARTTLS (required)" or "SSL/TLS" to refuse such a server, and prefer adding the certificate of a private mail server to the trust store of the API server. See [SMTP](../connect-your-data/data-sources-in-lowcoder/smtp.md).
* **Older API descriptions.** The OpenAPI file and Postman collection of the Lowcoder v1.0 API describe the interface as it was then. For example, `GET /api/datasources/info` now requires a `datasourceId` and the permission to manage that data source. Use the specification your installation serves at `/api/docs/openapi.json`.


## Upgrading from an earlier version


Earlier versions returned stored data source settings, and the npm registry settings of a workspace, to users who could not manage them. After you upgrade, rotate the credentials that were stored in:

* header, parameter and body values of REST, GraphQL and plugin data sources (tokens, API keys);
* extra connection parameters of SQL and Snowflake data sources, and the passwords of Snowflake data sources that used a password;
* Elasticsearch connection strings and Oracle JDBC URLs that contained a password;
* the npm registry settings of your workspaces.

Also review who can read your server logs, and rotate the credentials that earlier logs may hold.


## Other security measures within Lowcoder


Lowcoder provides secure-by-default service.


* All connections on Lowcoder Cloud are encrypted with [TLS](https://en.wikipedia.org/wiki/Public_key_certificate).
* Secrets of a data source, such as database passwords and private keys, are encrypted with AES-256.
* Self-hosted Lowcoder instances can be configured with unique encryption salt values.
* Server-side data source connections from [app.lowcoder.cloud](https://app.lowcoder.cloud) use a static outbound IP. See [Configure IP allowlists](../connect-your-data/data-source-basics/configure-ip-allowlists.md) for the current address, CIDR notation, and firewall setup instructions.
* The API and Node services for app.lowcoder.cloud run in US East (Ashburn).
* Lowcoder Cloud ensures data redundancy on all cloud instances, so you do not need to worry about a single point of failure or data loss.
* Internal access to Lowcoder Cloud is controlled through [two-factor authentication (2FA)](https://en.wikipedia.org/wiki/Help:Two-factor_authentication) and audit logs.


## Feedback


Should you have any questions about data security in Lowcoder, please feel free to contact us. We welcome any feedback on our service from security experts and all users.

