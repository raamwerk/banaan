import * as opaque from '@serenity-kit/opaque';
import { beforeAll, describe, expect, it } from 'vitest';
import { createAccount, unwrapAccountKeyWithPassword } from './keys';
import * as client from './opaque-client';
import { generateRecoveryKey } from './recovery';
import { sodiumReady } from './sodium';

const USER = '3f0e8a52-1d7b-4c1e-9a7f-6b1f2b1b0c11';

beforeAll(async () => {
  await Promise.all([sodiumReady(), client.opaqueReady()]);
});

function register(serverSetup: string, username: string, password: string) {
  const start = client.startRegistration(password);
  const { registrationResponse } = opaque.server.createRegistrationResponse({
    serverSetup,
    userIdentifier: username,
    registrationRequest: start.registrationRequest,
  });
  return client.finishRegistration(username, password, start.clientRegistrationState, registrationResponse);
}

function login(serverSetup: string, username: string, record: string | null, password: string) {
  const start = client.startLogin(password);
  const srv = opaque.server.startLogin({
    serverSetup,
    userIdentifier: username,
    registrationRecord: record,
    startLoginRequest: start.startLoginRequest,
    identifiers: client.opaqueIdentifiers(username),
  });
  const fin = client.finishLogin(username, password, start.clientLoginState, srv.loginResponse);
  return { fin, srv };
}

describe('OPAQUE + key hierarchy end to end', () => {
  const serverSetup = opaque.server.createSetup();

  it('derives the same export key at login and unwraps the account key', { timeout: 30_000 }, () => {
    const reg = register(serverSetup, 'alice', 'correct horse battery staple');
    const { bundle, secrets } = createAccount(USER, reg.exportKey, generateRecoveryKey());
    const { fin, srv } = login(serverSetup, 'alice', reg.registrationRecord, 'correct horse battery staple');
    expect(fin).toBeDefined();
    const { sessionKey } = opaque.server.finishLogin({
      serverLoginState: srv.serverLoginState,
      finishLoginRequest: fin!.finishLoginRequest,
      identifiers: client.opaqueIdentifiers('alice'),
    });
    expect(sessionKey).toBe(fin!.sessionKey);
    expect(unwrapAccountKeyWithPassword(USER, fin!.exportKey, bundle.wrappedAccountKeyPassword)).toEqual(
      secrets.accountKey,
    );
  });

  it('fails on a wrong password without contacting the server again', { timeout: 30_000 }, () => {
    const reg = register(serverSetup, 'bob', 'right password 123');
    expect(login(serverSetup, 'bob', reg.registrationRecord, 'wrong password 123').fin).toBeUndefined();
  });

  it('normalises passwords (NFKC) consistently', { timeout: 30_000 }, () => {
    const reg = register(serverSetup, 'carol', 'ﬁne password ①');
    expect(login(serverSetup, 'carol', reg.registrationRecord, 'fine password 1').fin).toBeDefined();
  });

  it('produces an indistinguishable response for unknown users', { timeout: 30_000 }, () => {
    const reg = register(serverSetup, 'dave', 'pw for dave 123');
    const real = login(serverSetup, 'dave', reg.registrationRecord, 'guess 123');
    const fake = login(serverSetup, 'nobody', null, 'guess 123');
    expect(fake.fin).toBeUndefined();
    expect(fake.srv.loginResponse.length).toBe(real.srv.loginResponse.length);
  });
});

describe('OPAQUE parameter and identifier binding', () => {
  const serverSetup = opaque.server.createSetup();

  it('fails when the client uses weaker key-stretching than at registration', { timeout: 30_000 }, () => {
    const reg = register(serverSetup, 'erin', 'erin password 123');
    const start = client.startLogin('erin password 123');
    const srv = opaque.server.startLogin({
      serverSetup,
      userIdentifier: 'erin',
      registrationRecord: reg.registrationRecord,
      startLoginRequest: start.startLoginRequest,
      identifiers: client.opaqueIdentifiers('erin'),
    });
    const weak = opaque.client.finishLogin({
      password: 'erin password 123',
      clientLoginState: start.clientLoginState,
      loginResponse: srv.loginResponse,
      identifiers: client.opaqueIdentifiers('erin'),
      // Note: serenity-kit's 'memory-constrained' preset equals OPAQUE_KSF (m=64 MiB, t=3, p=4).
      keyStretching: { 'argon2id-custom': { iterations: 1, memory: 1024, parallelism: 1 } },
    });
    expect(weak).toBeUndefined();
  });

  it('fails when the server binds a different client identifier', { timeout: 30_000 }, () => {
    const reg = register(serverSetup, 'frank', 'frank password 1');
    const start = client.startLogin('frank password 1');
    const srv = opaque.server.startLogin({
      serverSetup,
      userIdentifier: 'frank',
      registrationRecord: reg.registrationRecord,
      startLoginRequest: start.startLoginRequest,
      identifiers: client.opaqueIdentifiers('mallory'),
    });
    expect(client.finishLogin('frank', 'frank password 1', start.clientLoginState, srv.loginResponse)).toBeUndefined();
  });
});
