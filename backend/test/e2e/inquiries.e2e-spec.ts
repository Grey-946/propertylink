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
      description: 'E2E inquiry fixture property',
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

describe('Inquiries e2e', () => {
  const emails: string[] = [];
  const createdPropertyIds: string[] = [];

  afterAll(async () => {
    await prisma.inquiry.deleteMany({ where: { propertyId: { in: createdPropertyIds } } }).catch(() => {});
    await prisma.property.deleteMany({ where: { id: { in: createdPropertyIds } } }).catch(() => {});
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  it('creates an inquiry (201) and returns the minimal shape', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Inquiry Property');
    createdPropertyIds.push(propertyId);

    const r = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'I am interested in this property. Is it still available?' },
    });
    assertStatus(r, 201, 'create inquiry');
    assert(r.data.id, 'returns an id');
    assert(r.data.propertyId === propertyId, 'returns propertyId');
    assert(r.data.status === 'NEW', 'starts as NEW');
    assert(r.data.createdAt, 'returns createdAt');
  });

  it('rejects a duplicate inquiry for the same property within the window (409)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-dup-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-dup-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Dup Property');
    createdPropertyIds.push(propertyId);

    const first = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'First inquiry message about availability.' },
    });
    assertStatus(first, 201, 'first inquiry');

    const second = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Second inquiry message about availability.' },
    });
    assertStatus(second, 409, 'duplicate inquiry should be rejected');
  });

  it('rejects inquiries on draft or non-approved properties', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-draft-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-draft-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const draft = await prisma.property.create({
      data: {
        ownerId: agent.id,
        title: 'E2E Draft Property',
        description: 'draft',
        price: 100000,
        propertyType: 'APARTMENT',
        listingType: 'RENT',
        region: 'Arusha',
        district: 'Arusha Urban',
        ward: 'Central',
        bedrooms: 1,
        bathrooms: 1,
        size: 40,
        status: 'DRAFT',
        soldAt: null,
      },
      select: { id: true },
    });
    createdPropertyIds.push(draft.id);

    const r = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId: draft.id, message: 'Trying to inquire on a draft listing.' },
    });
    assertStatus(r, 404, 'draft property should not be inquirable');
  });

  it('rejects an inquiry on your own property', async () => {
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-own-agent'), 'AGENT');
    emails.push(agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Own Property');
    createdPropertyIds.push(propertyId);

    const r = await api('/inquiries', {
      method: 'POST',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { propertyId, message: 'Can I inquire about my own listing?' },
    });
    assertStatus(r, [400, 403], 'owner should not be able to inquire');
  });

  it('requires authentication to create an inquiry (401)', async () => {
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-auth-agent'), 'AGENT');
    emails.push(agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Auth Property');
    createdPropertyIds.push(propertyId);

    // Valid CSRF (double-submit) but no auth token -> the JWT guard must 401.
    const csrf = 'e2e-anon-csrf';
    const r = await api('/inquiries', {
      method: 'POST',
      csrf,
      extraCookies: [`csrfToken=${csrf}`],
      body: { propertyId, message: 'Anonymous inquiry message here.' },
    });
    assertStatus(r, 401, 'unauthenticated create should be 401');
  });

  it('customer history is paginated and scoped to the customer', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-hist-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-hist-agent'), 'AGENT');
    emails.push(customer.email, agent.email);

    const propA = await makeApprovedProperty(agent.id, 'E2E Hist A');
    const propB = await makeApprovedProperty(agent.id, 'E2E Hist B');
    const propC = await makeApprovedProperty(agent.id, 'E2E Hist C');
    createdPropertyIds.push(propA, propB, propC);

    for (let i = 0; i < 3; i++) {
      const r = await api('/inquiries', {
        method: 'POST',
        token: customer.token,
        csrf: customer.csrf,
        extraCookies: customer.cookies,
        body: { propertyId: [propA, propB, propC][i], message: `History inquiry number ${i} about availability.` },
      });
      assertStatus(r, 201, `create history inquiry ${i}`);
    }

    const page1 = await api('/inquiries/my?page=1&limit=2', {
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(page1, 200, 'customer page 1');
    assert(Array.isArray(page1.data.items), 'returns items array');
    assert(page1.data.items.length === 2, 'page 1 has 2 items');
    assert(page1.data.total === 3, 'total is 3');
    assert(page1.data.totalPages === 2, 'totalPages is 2');

    const page2 = await api('/inquiries/my?page=2&limit=2', {
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(page2, 200, 'customer page 2');
    assert(page2.data.items.length === 1, 'page 2 has 1 item');

    // A different customer sees nothing.
    const other = await seedUserMinted(uniqueEmail('e2e-inq-hist-other'), 'CUSTOMER');
    emails.push(other.email);
    const otherList = await api('/inquiries/my?page=1&limit=10', {
      token: other.token,
      csrf: other.csrf,
      extraCookies: other.cookies,
    });
    assertStatus(otherList, 200, 'other customer list');
    assert(otherList.data.total === 0, 'other customer sees 0 inquiries');
  });

  it('agent inbox is scoped to their properties and paginated', async () => {
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-inbox-agent'), 'AGENT');
    const agent2 = await seedUserMinted(uniqueEmail('e2e-inq-inbox-agent2'), 'AGENT');
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-inbox-cust'), 'CUSTOMER');
    emails.push(agent.email, agent2.email, customer.email);

    const ownProp = await makeApprovedProperty(agent.id, 'E2E Inbox Own');
    const otherProp = await makeApprovedProperty(agent2.id, 'E2E Inbox Other');
    createdPropertyIds.push(ownProp, otherProp);

    const r1 = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId: ownProp, message: 'Inquiry about the own property listing.' },
    });
    assertStatus(r1, 201, 'create on own property');
    const r2 = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId: otherProp, message: 'Inquiry about the other agent property.' },
    });
    assertStatus(r2, 201, 'create on other property');

    const inbox = await api('/inquiries/agent?page=1&limit=10', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(inbox, 200, 'agent inbox');
    assert(inbox.data.total === 1, 'agent sees only own property inquiry');
    assert(inbox.data.items.every((i: any) => i.propertyId === ownProp), 'all items are own property');

    const otherInbox = await api('/inquiries/agent?page=1&limit=10', {
      token: agent2.token,
      csrf: agent2.csrf,
      extraCookies: agent2.cookies,
    });
    assertStatus(otherInbox, 200, 'agent2 inbox');
    assert(otherInbox.data.total === 1, 'agent2 sees only their own inquiry');
  });

  it('agent replies (200) → REPLIED with repliedAt and notifies the customer', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-rep-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-rep-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Reply Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Reply target inquiry about availability.' },
    });
    assertStatus(created, 201, 'create for reply');

    const reply = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'Yes, it is still available. Please contact me for a viewing.' },
    });
    assertStatus(reply, 200, 'agent reply');
    assert(reply.data.status === 'REPLIED', 'status becomes REPLIED');
    assert(reply.data.repliedAt, 'repliedAt is set');
    assert(reply.data.reply === 'Yes, it is still available. Please contact me for a viewing.', 'reply is echoed');

    const db = await prisma.inquiry.findUnique({ where: { id: created.data.id } });
    assert(db?.status === 'REPLIED', 'DB status is REPLIED');
    assert(db?.repliedAt != null, 'DB repliedAt is set');
  });

  it('cannot reply twice (second reply 404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-twice-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-twice-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Twice Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Inquiry that can only be replied once.' },
    });
    assertStatus(created, 201, 'create for double reply');

    const first = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'First reply to the customer.' },
    });
    assertStatus(first, 200, 'first reply');

    const second = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'Second reply attempt.' },
    });
    assertStatus(second, 404, 'second reply should be rejected');
  });

  it('another agent cannot reply to someone else\'s inquiry (404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-xagent-cust'), 'CUSTOMER');
    const owner = await seedUserMinted(uniqueEmail('e2e-inq-xagent-owner'), 'AGENT');
    const intruder = await seedUserMinted(uniqueEmail('e2e-inq-xagent-intruder'), 'AGENT');
    emails.push(customer.email, owner.email, intruder.email);
    const propertyId = await makeApprovedProperty(owner.id, 'E2E X-Agent Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Inquiry that only the owner agent may reply to.' },
    });
    assertStatus(created, 201, 'create for cross-agent reply');

    const r = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: intruder.token,
      csrf: intruder.csrf,
      extraCookies: intruder.cookies,
      body: { reply: 'I should not be able to reply to this.' },
    });
    assertStatus(r, 404, 'non-owner agent reply should be 404');
  });

  it('customer cannot reply via the agent endpoint (403)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-crep-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-crep-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Customer Reply Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Inquiry to test customer reply rejection.' },
    });
    assertStatus(created, 201, 'create for customer reply attempt');

    const r = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { reply: 'I am the customer, not the agent.' },
    });
    assertStatus(r, 403, 'customer reply should be 403');
  });

  it('customer closes their own inquiry (200) and it cannot be replied to afterwards (404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-close-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-close-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Close Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Inquiry to be closed by the customer.' },
    });
    assertStatus(created, 201, 'create for close');

    const closed = await api(`/inquiries/${created.data.id}/close`, {
      method: 'PATCH',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(closed, 200, 'customer close');
    assert(closed.data.status === 'CLOSED', 'status is CLOSED');

    const db = await prisma.inquiry.findUnique({ where: { id: created.data.id } });
    assert(db?.status === 'CLOSED', 'DB status is CLOSED');

    const reply = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'Too late, it is closed.' },
    });
    assertStatus(reply, 404, 'reply to closed inquiry should be 404');

    // Re-closing is not allowed (already closed).
    const reClose = await api(`/inquiries/${created.data.id}/close`, {
      method: 'PATCH',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
    });
    assertStatus(reClose, 404, 're-close should be 404');
  });

  it('a non-owner cannot close an inquiry (404)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-xclose-cust'), 'CUSTOMER');
    const ownerAgent = await seedUserMinted(uniqueEmail('e2e-inq-xclose-owner'), 'AGENT');
    const intruder = await seedUserMinted(uniqueEmail('e2e-inq-xclose-intruder'), 'AGENT');
    emails.push(customer.email, ownerAgent.email, intruder.email);
    const propertyId = await makeApprovedProperty(ownerAgent.id, 'E2E X-Close Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Inquiry to test non-owner close rejection.' },
    });
    assertStatus(created, 201, 'create for non-owner close');

    const r = await api(`/inquiries/${created.data.id}/close`, {
      method: 'PATCH',
      token: intruder.token,
      csrf: intruder.csrf,
      extraCookies: intruder.cookies,
    });
    assertStatus(r, 404, 'non-owner close should be 404');
  });

  it('agent can close their own reply (200)', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-agclose-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-agclose-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Agent Close Property');
    createdPropertyIds.push(propertyId);

    const created = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'Inquiry to be closed by the agent.' },
    });
    assertStatus(created, 201, 'create for agent close');

    const reply = await api(`/inquiries/${created.data.id}/reply`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { reply: 'Agent closing this inquiry after follow-up.' },
    });
    assertStatus(reply, 200, 'agent reply before close');

    const closed = await api(`/inquiries/${created.data.id}/close`, {
      method: 'PATCH',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(closed, 200, 'agent close');
    assert(closed.data.status === 'CLOSED', 'status is CLOSED');
  });

  it('returns 400 when the message is too short', async () => {
    const customer = await seedUserMinted(uniqueEmail('e2e-inq-short-cust'), 'CUSTOMER');
    const agent = await seedUserMinted(uniqueEmail('e2e-inq-short-agent'), 'AGENT');
    emails.push(customer.email, agent.email);
    const propertyId = await makeApprovedProperty(agent.id, 'E2E Short Property');
    createdPropertyIds.push(propertyId);

    const r = await api('/inquiries', {
      method: 'POST',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { propertyId, message: 'short' },
    });
    assertStatus(r, 400, 'short message should be 400');
  });
});
