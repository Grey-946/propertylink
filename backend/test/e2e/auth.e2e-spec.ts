import {
  api,
  assert,
  assertStatus,
  cleanupUsers,
  prisma,
  seedUser,
  uniqueEmail,
} from './helpers';

describe('Auth & access control e2e', () => {
  const emails: string[] = [];

  afterAll(async () => {
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  it('registers a customer, verifies email, and logs in', async () => {
    const email = uniqueEmail('e2e-auth');
    emails.push(email);

    const reg = await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'E2E Auth User',
        email,
        phone: `+2557${String(Date.now()).slice(-10)}`,
        password: 'password123',
      },
    });
    assertStatus(reg, [200, 201], 'register');

    await (await import('./helpers')).markEmailVerified(email);

    const login = await api('/auth/login', {
      method: 'POST',
      body: { email, password: 'password123' },
    });
    assertStatus(login, [200, 201], 'login');
    assert(login.data.accessToken, 'login should return accessToken');
    assert(login.data.user, 'login should return user');
  });

  it('rejects login with wrong password', async () => {
    const email = uniqueEmail('e2e-auth-bad');
    emails.push(email);

    await api('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'E2E Bad Password',
        email,
        phone: `+2557${String(Date.now() + 1).slice(-10)}`,
        password: 'password123',
      },
    });
    await (await import('./helpers')).markEmailVerified(email);

    const login = await api('/auth/login', {
      method: 'POST',
      body: { email, password: 'wrong-password' },
    });
    assert(login.status === 401, `wrong password should 401, got ${login.status}`);
  });

  it('returns 401 for protected endpoint without token', async () => {
    const r = await api('/verification/status');
    assertStatus(r, 401, 'verification status without token');
  });

  it('rejects non-agent from verification submit', async () => {
    const customer = await seedUser(uniqueEmail('e2e-agent-gate'), 'CUSTOMER');
    emails.push(customer.email);

    const r = await api('/verification/submit', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(r, 403, 'customer submit verification');
  });
});
