import {
  api,
  assert,
  assertStatus,
  cleanupUsers,
  prisma,
  seedUser,
  uniqueEmail,
} from './helpers';

describe('Granular admin RBAC e2e', () => {
  const emails: string[] = [];

  afterAll(async () => {
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  it('ADMIN bypasses permissions and can suspend', async () => {
    const admin = await seedUser(uniqueEmail('e2e-rbac-admin'), 'ADMIN');
    const target = await seedUser(uniqueEmail('e2e-rbac-target'), 'CUSTOMER');
    emails.push(admin.email, target.email);

    const r = await api(`/admin/users/${target.id}/suspend`, {
      method: 'POST',
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
      body: { reason: 'e2e admin suspend' },
    });
    assertStatus(r, [200, 201], 'admin suspend');

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    assert(updated.accountStatus === 'SUSPENDED', 'target should be suspended');
  });

  it('user with user.suspend permission can suspend; without it gets 403', async () => {
    const admin = await seedUser(uniqueEmail('e2e-rbac-admin2'), 'ADMIN');
    const rbac = await seedUser(uniqueEmail('e2e-rbac-agent'), 'AGENT', ['user.suspend']);
    const noPerm = await seedUser(uniqueEmail('e2e-rbac-noperm'), 'AGENT', []);
    const target1 = await seedUser(uniqueEmail('e2e-rbac-target1'), 'CUSTOMER');
    const target2 = await seedUser(uniqueEmail('e2e-rbac-target2'), 'CUSTOMER');
    emails.push(admin.email, rbac.email, noPerm.email, target1.email, target2.email);

    // With permission -> 200/201
    const withPerm = await api(`/admin/users/${target1.id}/suspend`, {
      method: 'POST',
      token: rbac.token,
      csrf: rbac.csrf,
      extraCookies: rbac.cookies,
      body: { reason: 'e2e rbac with permission' },
    });
    assertStatus(withPerm, [200, 201], 'rbac user with user.suspend can suspend');

    // Without permission -> 403
    const withoutPerm = await api(`/admin/users/${target2.id}/suspend`, {
      method: 'POST',
      token: noPerm.token,
      csrf: noPerm.csrf,
      extraCookies: noPerm.cookies,
      body: { reason: 'e2e rbac without permission' },
    });
    assertStatus(withoutPerm, 403, 'rbac user without permission should 403');
  });

  it('admin can grant granular permissions and they take effect on next login', async () => {
    const admin = await seedUser(uniqueEmail('e2e-rbac-admin3'), 'ADMIN');
    const rbac = await seedUser(uniqueEmail('e2e-rbac-agent3'), 'AGENT', []);
    const target = await seedUser(uniqueEmail('e2e-rbac-target3'), 'CUSTOMER');
    emails.push(admin.email, rbac.email, target.email);

    // Grant user.suspend
    const grant = await api(`/admin/users/${rbac.id}/permissions`, {
      method: 'PATCH',
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
      body: { permissions: ['user.suspend'] },
    });
    assertStatus(grant, [200, 201], 'grant permissions');

    // Re-login to pick up new permissions in the JWT
    const reLogin = await (await import('./helpers')).loginRetry('/auth/login', {
      email: rbac.email,
      password: 'password123',
    });
    assertStatus(reLogin, [200, 201], 're-login after grant');

    const r = await api(`/admin/users/${target.id}/suspend`, {
      method: 'POST',
      token: reLogin.data.accessToken,
      csrf: (await import('./helpers')).cookieValue(reLogin.cookies, 'csrfToken') ?? 'x',
      extraCookies: [...reLogin.cookies],
      body: { reason: 'e2e after grant' },
    });
    assertStatus(r, [200, 201], 'suspend after grant');
  });

  it('cannot modify ADMIN permissions', async () => {
    const admin = await seedUser(uniqueEmail('e2e-rbac-admin4'), 'ADMIN');
    emails.push(admin.email);

    const r = await api(`/admin/users/${admin.id}/permissions`, {
      method: 'PATCH',
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
      body: { permissions: ['audit.read'] },
    });
    assertStatus(r, 403, 'cannot modify ADMIN permissions');
  });

  it('get permissions endpoint returns the list', async () => {
    const admin = await seedUser(uniqueEmail('e2e-rbac-admin5'), 'ADMIN');
    const rbac = await seedUser(uniqueEmail('e2e-rbac-agent5'), 'AGENT', ['audit.read']);
    emails.push(admin.email, rbac.email);

    const r = await api(`/admin/users/${rbac.id}/permissions`, {
      method: 'GET',
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
    });
    assertStatus(r, 200, 'get permissions');
    assert(Array.isArray(r.data.permissions), 'permissions should be an array');
    assert(r.data.permissions.includes('audit.read'), 'should include audit.read');
  });
});
