---
description: Send email from your apps with an SMTP server
---

# SMTP

An **SMTP** data source lets your apps send email through a mail server: transactional messages, notifications, reports. A query of this data source sends one message.

## Settings

* **Host** and **Port**: the mail server. The port is 25 when you leave it empty or enter 0.
* **TLS mode**: how the connection to the server is secured.
  * **STARTTLS (when offered)** is the default. The connection starts in plain text and is upgraded when the server offers STARTTLS (usually port 587 or 25). If the server does not offer it, the mail, and the login if you set one, travel in plain text.
  * **STARTTLS (required)** is the same, but a server that does not offer STARTTLS is refused.
  * **SSL/TLS (implicit)** speaks TLS from the first byte (usually port 465).
* **User name** and **Password**: the login of the mail server. Without a user name, Lowcoder does not log in (an open relay).
* **Trust any server certificate (no verification)**: see below. Off by default.

Use **STARTTLS (required)** or **SSL/TLS (implicit)** when the login must not travel in plain text.

## Trust any server certificate

By default, Lowcoder checks the certificate of the mail server like any other TLS client: it must be issued by an authority the Lowcoder server trusts, and it must not have expired. A mail server with a self-signed certificate, or one issued by your own authority, is refused with a TLS error.

The option **Trust any server certificate (no verification)** turns this check off for the data source. With it on, the data source accepts **any** certificate: self-signed, expired, from an unknown issuer, or issued for another host. The settings page shows a warning while the option is on.

{% hint style="danger" %}
The option removes the protection that TLS gives against interception. Anyone who can intercept the connection between the Lowcoder server and the mail server can present their own certificate and read the login and every mail sent through the data source. Use it only for a mail server on a network you trust.
{% endhint %}

The safer way to reach a server with a self-signed certificate or a private authority is to add its certificate to the trust store of the Lowcoder API server's Java runtime and to leave the option off. Make a copy of the JDK's `cacerts` file, add the certificate to the copy, and start the API server with

```
JAVA_OPTS="-Djavax.net.ssl.trustStore=/path/to/truststore -Djavax.net.ssl.trustStorePassword=<password>"
```

The option applies in all three TLS modes. Data sources created before the option existed have it off. An edit of a data source made through the API that leaves the option out keeps its stored value.
