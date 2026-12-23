import {
  api,
  assert,
  assertStatus,
  cleanupUsers,
  prisma,
  seedUserMinted,
  uniqueEmail,
} from './helpers';

async function makeApprovedProperty(
  ownerId: string,
  title: string,
): Promise<string> {
  const p = await prisma.property.create({
    data: {
      ownerId,
      title,
      description: 'E2E notification fixture property',
      price: 1_000_000,
      propertyType: 'HOUSE',
      listingType: 'SALE',
      region: 'Dar es Salaam',
      district: 'Kinondoni',
      ward: 'Mikocheni',
      bedrooms: 2,
      bathrooms: 1,
      size: 50,
      status: 'APPROVED',
      soldAt: null,
    },
    select: { id: true },
  });
  return p.id;
}

describe('Notifications e2e', () => {
  const emails: string[] = [];
  const createdPropertyIds: string[] = [];

  afterAll(async () => {
    await prisma.property.deleteMany({ where: { id: { in: createdPropertyIds } } }).catch(() => {});
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  it('creates a NEW_INQUIRY notification for the agent when a customer submits an inquiry', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-notif-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Notify Property');
    createdPropertyIds.push(propertyId);

    // Customer submits an inquiry.
    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'I am interested in this property. Is it still available?' },
    });
    assertStatus(created, 201, 'create inquiry');

    // Agent's unread count should be 1.
    const count = await api('/notifications/unread-count', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(count, 200, 'unread count');
    assert(count.data.count === 1, `expected unread count 1, got ${count.data.count}`);

    // Agent's notifications list should contain the new inquiry notification.
    const list = await api('/notifications', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(list, 200, 'notifications list');
    assert(Array.isArray(list.data.items), 'returns items array');
    const notif = list.data.items.find(
      (n: any) => n.type === 'NEW_INQUIRY' && n.inquiryId === created.data.id,
    );
    assert(notif, 'agent should receive NEW_INQUIRY notification');
    assert(notif.title === 'New Property Inquiry', `unexpected title: ${notif.title}`);
    assert(notif.isRead === false, 'notification should start unread');
  });

  it('marks a notification as read and updates unread count', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-read-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-notif-read-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Read Notify Property');
    createdPropertyIds.push(propertyId);

    // Create an inquiry to generate a notification.
    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Notification read test inquiry.' },
    });
    assertStatus(created, 201, 'create inquiry');

    const list = await api('/notifications', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(list, 200, 'notifications list');
    const notif = list.data.items[0];
    assert(notif, 'should have at least one notification');

    // Mark as read.
    const read = await api(`/notifications/${notif.id}/read`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(read, 200, 'mark as read');
    assert(read.data.isRead === true, 'should be marked read');

    // Unread count should now be 0.
    const count = await api('/notifications/unread-count', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(count, 200, 'unread count after read');
    assert(count.data.count === 0, `expected 0, got ${count.data.count}`);

    // Idempotent: marking again should still succeed.
    const readAgain = await api(`/notifications/${notif.id}/read`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(readAgain, 200, 're-mark as read (idempotent)');
  });

  it('users cannot access other users notifications (404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-x-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-notif-x-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E X Notify Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Cross-access test inquiry.' },
    });
    assertStatus(created, 201, 'create inquiry');

    const list = await api('/notifications', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(list, 200, 'agent notifications list');
    const notif = list.data.items.find((n: any) => n.type === 'NEW_INQUIRY');
    assert(notif, 'agent should have a notification');

    // Customer tries to read agent's notification -> 404.
    const read = await api(`/notifications/${notif.id}/read`, {
      method: 'PATCH',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(read, 404, 'customer cannot read agent notification');
  });

  it('requires authentication for notification endpoints (401)', async () => {
    const list = await api('/notifications');
    assertStatus(list, 401, 'list without auth');

    const count = await api('/notifications/unread-count');
    assertStatus(count, 401, 'unread count without auth');

    const read = await api('/notifications/some-id/read', { method: 'PATCH' });
    assertStatus(read, [401, 403], 'mark read without auth');
  });

  it('notification list is paginated', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-pag-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-notif-pag-agent'), 'AGENT');
    emails.push(customer.email, agent.email);

    // Create 3 properties and 3 inquiries.
    const propIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const pid = await makeApprovedProperty(agent.id, `E2E Pag Notify ${i}`);
      propIds.push(pid);
    }
    createdPropertyIds.push(...propIds);

    for (const pid of propIds) {
      const r = await api('/inquiries', {
        method: 'POST',
        token: customer.token,
        csrf: customer.csrf,
        extraCookies: customer.cookies,
        body: { propertyId: pid, message: 'Pagination test inquiry.' },
      });
      assertStatus(r, 201, 'create inquiry for pagination');
    }

    // Page 1, limit 2.
    const page1 = await api('/notifications?page=1&limit=2', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(page1, 200, 'page 1');
    assert(page1.data.items.length === 2, `page 1 has 2 items, got ${page1.data.items.length}`);
    assert(page1.data.total === 3, `total is 3, got ${page1.data.total}`);
    assert(page1.data.totalPages === 2, `totalPages is 2, got ${page1.data.totalPages}`);

    // Page 2, limit 2.
    const page2 = await api('/notifications?page=2&limit=2', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(page2, 200, 'page 2');
    assert(page2.data.items.length === 1, `page 2 has 1 item, got ${page2.data.items.length}`);
  });

  it('agent reply creates INQUIRY_REPLY notification for the customer', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-reply-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-notif-reply-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Reply Notify Property');
    createdPropertyIds.push(propertyId);

    // Customer submits an inquiry.
    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Reply notification test inquiry.' },
    });
    assertStatus(created, 201, 'create inquiry');
    const inquiryId = created.data.id;

    // Agent replies.
    const reply = await api(`/inquiries/${inquiryId}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'Thank you for your interest. The property is available for viewing.' },
    });
    assertStatus(reply, 200, 'agent reply');
    assert(reply.data.status === 'REPLIED', 'inquiry status is REPLIED');
    assert(reply.data.reply === 'Thank you for your interest. The property is available for viewing.', 'reply echoed');

    // Customer gets an INQUIRY_REPLY notification.
    const list = await api('/notifications', {
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(list, 200, 'customer notifications list');
    const notif = list.data.items.find(
      (n: any) => n.type === 'INQUIRY_REPLY' && n.inquiryId === inquiryId,
    );
    assert(notif, 'customer should receive INQUIRY_REPLY notification');
    assert(notif.title === 'Agent Replied', `unexpected title: ${notif.title}`);
    assert(notif.message === 'An agent has replied to your property inquiry.', `unexpected message: ${notif.message}`);
    assert(notif.isRead === false, 'notification should start unread');
  });

  it('second reply to an already-replied inquiry is rejected (404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-second-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-notif-second-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Second Reply Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Second reply test inquiry.' },
    });
    assertStatus(created, 201, 'create inquiry');
    const inquiryId = created.data.id;

    const first = await api(`/inquiries/${inquiryId}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'First reply.' },
    });
    assertStatus(first, 200, 'first reply');

    const second = await api(`/inquiries/${inquiryId}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'Second reply attempt.' },
    });
    assertStatus(second, 404, 'second reply rejected');
  });

  it('another agent cannot reply to someone else inquiry (404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-notif-xagent-cust'), 'CUSTOMER');
    const owner = await seedUserMinted(uniqueEmail('e2e-notif-xagent-owner'), 'AGENT');
    const intruder = await seedUserMinted(uniqueEmail('e2e-notif-xagent-intruder'), 'AGENT');
    emails.push(customer.email, owner.email, intruder.email);
    const propertyId = await makeApprovedProperty(owner.id, 'E2E X Agent Reply Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Cross-agent reply test inquiry.' },
    });
    assertStatus(created, 201, 'create inquiry');
    const inquiryId = created.data.id;

    const r = await api(`/inquiries/${inquiryId}/reply`, {
      method: 'PATCH',
      token: intruder.token,
      csrf: intruder.csrf,
      extraCookies: intruder.cookies,
      body: { reply: 'I should not be able to reply.' },
    });
    assertStatus(r, 404, 'non-owner agent reply rejected');
  });
});
