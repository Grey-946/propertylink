// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL TEMPLATE SELECTOR
// ==========================================

import {
  EmailTemplate,
  newInquiryEmail,
  inquiryReplyEmail,
  generalNotificationEmail,
} from "./email-templates";

// ==========================================
// OPTIONAL NOTIFICATION TYPES
// ==========================================

export const EmailNotificationType = {
  NEW_INQUIRY: "NEW_INQUIRY",

  INQUIRY_REPLY: "INQUIRY_REPLY",

  INQUIRY_REPLIED: "INQUIRY_REPLIED",
} as const;

// ==========================================
// SELECT NOTIFICATION EMAIL TEMPLATE
// ==========================================

export function selectNotificationEmailTemplate(
  notificationType: string,
): EmailTemplate {
  switch (notificationType) {
    // ======================================
    // CUSTOMER SUBMITTED PROPERTY INQUIRY
    // ======================================

    case EmailNotificationType.NEW_INQUIRY:
      return newInquiryEmail();

    // ======================================
    // DALALI REPLIED TO PROPERTY INQUIRY
    // ======================================

    case EmailNotificationType.INQUIRY_REPLY:
    case EmailNotificationType.INQUIRY_REPLIED:
      return inquiryReplyEmail();

    // ======================================
    // GENERAL OPTIONAL NOTIFICATION
    // ======================================

    default:
      return generalNotificationEmail(
        "New PropertyLink Notification",

        [
          "Hello,",
          "",
          "You have a new notification",
          "in your PropertyLink account.",
          "",
          "Sign in to PropertyLink Tanzania",
          "to view more information.",
        ].join("\n"),
      );
  }
}
