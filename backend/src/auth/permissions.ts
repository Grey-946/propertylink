export const Permissions = {
  // Verification
  VERIFICATION_MANAGE: "verification.manage",
  VERIFICATION_APPROVE: "verification.approve",
  // Users
  USER_MANAGE: "user.manage",
  USER_SUSPEND: "user.suspend",
  // Properties
  PROPERTY_MANAGE: "property.manage",
  PROPERTY_APPROVE: "property.approve",
  // Payments / subscriptions
  PAYMENTS_MANAGE: "payments.manage",
  // Audit / analytics / reports
  AUDIT_READ: "audit.read",
  ANALYTICS_READ: "analytics.read",
  REPORTS_MANAGE: "reports.manage",
  LEADS_MANAGE: "leads.manage",
  // Content
  FEATURED_MANAGE: "featured.manage",
} as const;

export type Permission = (typeof Permissions)[keyof typeof Permissions];
