import { join } from "node:path";
import { TLS_MATERIAL_ENV } from "../constants";

/** The TLS material of a run (made by scripts/run-in-docker.sh): the keys of the echo's TLS ports, their certificates and the password. */
export interface RunTlsMaterial {
  dir: string;
  trustedPfx: string;
  untrustedPfx: string;
  trustedCert: string;
  untrustedCert: string;
  password: string;
}

/** The run's TLS material is not there: the test was not started by the run script. */
export class TlsMaterialMissingError extends Error {
  constructor(variable: string) {
    super(`${variable} is not set: the run has no TLS material. Run the suite through e2e/scripts/run-in-docker.sh.`);
    this.name = "TlsMaterialMissingError";
  }
}

/** The paths and the password from the environment; throws `TlsMaterialMissingError` when either variable is unset. Reads only `env`. */
export function runTlsMaterial(env: NodeJS.ProcessEnv = process.env): RunTlsMaterial {
  const dir = env[TLS_MATERIAL_ENV.DIR];
  if (!dir) throw new TlsMaterialMissingError(TLS_MATERIAL_ENV.DIR);
  const password = env[TLS_MATERIAL_ENV.PFX_PASSWORD];
  if (!password) throw new TlsMaterialMissingError(TLS_MATERIAL_ENV.PFX_PASSWORD);
  return {
    dir,
    trustedPfx: join(dir, "smtps-trusted.p12"),
    untrustedPfx: join(dir, "smtps-untrusted.p12"),
    trustedCert: join(dir, "smtps-trusted.cert.pem"),
    untrustedCert: join(dir, "smtps-untrusted.cert.pem"),
    password,
  };
}
