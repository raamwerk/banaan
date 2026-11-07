import * as opaque from '@serenity-kit/opaque';
import { normalizePassword } from './identity';
import { OPAQUE_KSF } from './kdf';

/**
 * Thin wrapper around the OPAQUE client (SECURITY.md §3). The key-stretching config is
 * fixed here so callers cannot weaken it, and the (normalized) username is bound into the
 * protocol as the client identifier; the server must pass the same identifier.
 */
export async function opaqueReady(): Promise<void> {
  await opaque.ready;
}

export const opaqueIdentifiers = (username: string) => ({ client: username });

export function startRegistration(password: string) {
  return opaque.client.startRegistration({ password: normalizePassword(password) });
}

export function finishRegistration(
  username: string,
  password: string,
  clientRegistrationState: string,
  registrationResponse: string,
) {
  return opaque.client.finishRegistration({
    password: normalizePassword(password),
    clientRegistrationState,
    registrationResponse,
    identifiers: opaqueIdentifiers(username),
    keyStretching: OPAQUE_KSF.config,
  });
}

export function startLogin(password: string) {
  return opaque.client.startLogin({ password: normalizePassword(password) });
}

/** Returns undefined when the password is wrong (or the server response is invalid). */
export function finishLogin(username: string, password: string, clientLoginState: string, loginResponse: string) {
  return opaque.client.finishLogin({
    password: normalizePassword(password),
    clientLoginState,
    loginResponse,
    identifiers: opaqueIdentifiers(username),
    keyStretching: OPAQUE_KSF.config,
  });
}
