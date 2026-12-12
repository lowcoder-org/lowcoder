Test-only RSA key fixtures of SnowflakePrivateKeysTest. They were generated for these tests with OpenSSL 3.0, protect nothing,
and must never be used anywhere else. All encrypted-* files and legacy-encrypted-pkcs1.pem hold the same 2048-bit key,
encrypted with the passphrase "fixture-passphrase"; public.pem is its public key. The unencrypted forms used by the tests are
generated in memory.

  openssl pkcs8 -topk8 -v2 aes-256-cbc                  encrypted-pbes2-aes256.pem
  openssl pkcs8 -topk8 -v1 PBE-SHA1-3DES                encrypted-pbes1-3des.pem
  openssl pkcs8 -topk8 -v2 aes-256-cbc -iter 5000000    encrypted-iter-5000000.pem
  openssl pkcs8 -topk8 -scrypt                          encrypted-scrypt.pem
  openssl rsa -traditional -aes256                      legacy-encrypted-pkcs1.pem
