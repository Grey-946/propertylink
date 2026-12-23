jest.mock('@nestjs/common', () => ({
  Injectable: () => () => {},
  ForbiddenException: class ForbiddenException extends Error {
    constructor(message?: string) {
      super(message);
      this.name = 'ForbiddenException';
    }
  },
  CanActivate: class CanActivate {},
  ExecutionContext: class ExecutionContext {},
}));

jest.mock('@nestjs/core', () => ({
  Reflector: class Reflector {
    get() {
      return undefined;
    }
    getAllAndOverride() {
      return undefined;
    }
  },
}));

import { RolesGuard } from './roles.guard';
import { Reflector } from '@nestjs/core';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  const makeContext = (user: any) =>
    ({
      getHandler: () => (() => {}),
      getClass: () => class {},
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as any;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('allows when no roles or permissions required', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(undefined) // roles
      .mockReturnValueOnce(undefined); // permissions

    expect(guard.canActivate(makeContext({ role: 'CUSTOMER' }))).toBe(true);
  });

  it('allows ADMIN with required permissions (bypass)', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN']) // roles
      .mockReturnValueOnce(['user.suspend']); // permissions

    expect(guard.canActivate(makeContext({ role: 'ADMIN', permissions: [] }))).toBe(true);
  });

  it('allows non-ADMIN holding all required permissions', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN']) // roles (ignored when permissions present)
      .mockReturnValueOnce(['user.suspend']); // permissions

    expect(
      guard.canActivate(makeContext({ role: 'AGENT', permissions: ['user.suspend'] })),
    ).toBe(true);
  });

  it('denies non-ADMIN missing required permissions', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN'])
      .mockReturnValueOnce(['user.suspend', 'audit.read']);

    expect(() =>
      guard.canActivate(makeContext({ role: 'AGENT', permissions: ['user.suspend'] })),
    ).toThrow('You do not have permission to perform this action');
  });

  it('denies non-ADMIN missing permissions entirely', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN'])
      .mockReturnValueOnce(['user.suspend']);

    expect(() =>
      guard.canActivate(makeContext({ role: 'AGENT', permissions: [] })),
    ).toThrow('You do not have permission to perform this action');
  });

  it('denies when role required and no permissions and role mismatch', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN']) // roles
      .mockReturnValueOnce(undefined); // permissions

    expect(guard.canActivate(makeContext({ role: 'AGENT' }))).toBe(false);
  });

  it('allows when role matches and no permissions required', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN'])
      .mockReturnValueOnce(undefined);

    expect(guard.canActivate(makeContext({ role: 'ADMIN' }))).toBe(true);
  });

  it('denies when no user role', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['ADMIN'])
      .mockReturnValueOnce(undefined);

    expect(guard.canActivate(makeContext({}))).toBe(false);
  });
});
