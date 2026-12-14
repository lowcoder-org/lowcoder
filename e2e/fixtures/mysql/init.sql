-- Data of the MySQL sidecar that run-in-docker.sh starts only with E2E_INCLUDE_SQL_SIDECARS=1. The image runs this file once, in the database
-- named by MYSQL_DATABASE (MYSQL.DATABASE of e2e/src/constants.ts). The table is read-only for the tests; the run script waits for its row.
-- signed_big is beyond 2^53, unsigned_big is 2^64 - 1 (beyond a signed 64-bit integer), small is the value every client holds exactly.
CREATE TABLE big_numbers (
    id INT PRIMARY KEY,
    signed_big BIGINT NOT NULL,
    unsigned_big BIGINT UNSIGNED NOT NULL,
    small BIGINT NOT NULL
);
INSERT INTO big_numbers (id, signed_big, unsigned_big, small) VALUES (1, 952445855351957304, 18446744073709551615, 42);
