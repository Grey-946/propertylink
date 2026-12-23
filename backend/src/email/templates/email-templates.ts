// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL NOTIFICATION TEMPLATES
// ==========================================

export interface EmailTemplate {
  subject: string;
  text: string;
  html: string;
}

// ==========================================
// ESCAPE UNTRUSTED HTML CONTENT
// ==========================================

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ==========================================
// NORMALIZE EMAIL SUBJECTS
// ==========================================

function safeSubject(value: string): string {
  const result = value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return (
    result.slice(0, 150) ||
    "PropertyLink Notification"
  );
}

// ==========================================
// VALIDATE FRONTEND URL
// ==========================================

function getFrontendUrl(): string {
  const configured =
    process.env.FRONTEND_URL ??
    process.env.APP_URL ??
    "http://localhost:3000";

  const url = new URL(configured);

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "Invalid FRONTEND_URL configuration",
    );
  }

  if (
    process.env.NODE_ENV === "production" &&
    url.protocol !== "https:"
  ) {
    throw new Error(
      "Production requires an HTTPS frontend URL",
    );
  }

  return url.toString();
}

// ==========================================
// BRANDED EMAIL LAYOUT
// ==========================================

function brandedLayout({
  subject,
  title,
  bodyHtml,
  bodyText,
  actionUrl,
  actionText,
}: {
  subject: string;
  title: string;
  bodyHtml: string;
  bodyText: string;
  actionUrl?: string;
  actionText?: string;
}): EmailTemplate {
  const frontendUrl = getFrontendUrl();
  const normalizedSubject = safeSubject(subject);

  const html = [
    "<!DOCTYPE html>",
    "<html lang=\"en\">",
    "<head>",
    "  <meta charset=\"UTF-8\" />",
    "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />",
    `  <title>${escapeHtml(normalizedSubject)}</title>`,
    "</head>",
    "  <body style=\"margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background:#f4f4f4;\">",
    "    <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\">",
    "      <tr>",
    "        <td align=\"center\" style=\"padding:20px 10px;\">",
    "          <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;\">",
    "            <tr>",
    "              <td align=\"center\" style=\"background:#1e3a8a;padding:24px;\">",
    "                <h1 style=\"margin:0;font-size:22px;color:#ffffff;\">PropertyLink</h1>",
    "                <p style=\"margin:4px 0 0;font-size:13px;color:#c7d2fe;\">Tanzania Property Marketplace</p>",
    "              </td>",
    "            </tr>",
    "            <tr>",
    "              <td style=\"padding:24px;color:#1f2937;font-size:15px;line-height:1.6;\">",
    `                <h2 style=\"margin:0 0 12px;font-size:18px;color:#111827;\">${escapeHtml(title)}</h2>`,
    `                ${bodyHtml}`,
    actionUrl && actionText
      ? [
        "                <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\">",
        "                  <tr>",
        `                    <td align=\"center\" style=\"padding:16px 0;\">`,
        `                      <a href=\"${escapeHtml(actionUrl)}\" style=\"display:inline-block;padding:12px 24px;background:#1e3a8a;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;\">${escapeHtml(actionText)}</a>`,
        "                    </td>",
        "                  </tr>",
        "                </table>",
      ].join("\n")
      : "",
    "                <p style=\"margin:20px 0 0;font-size:13px;color:#6b7280;\">If you did not expect this email, you can ignore it.</p>",
    `                <p style=\"margin:8px 0 0;font-size:13px;color:#6b7280;\">View this in your PropertyLink account: ${escapeHtml(frontendUrl)}</p>`,
    "              </td>",
    "            </tr>",
    "            <tr>",
    `              <td align=\"center\" style=\"padding:16px;color:#9ca3af;font-size:12px;\">PropertyLink Tanzania &bull; ${new Date().getFullYear()}</td>`,
    "            </tr>",
    "          </table>",
    "        </td>",
    "      </tr>",
    "    </table>",
    "  </body>",
    "</html>",
  ].join("\n");

  const text = [
    "PropertyLink Tanzania",
    "",
    title,
    "",
    bodyText,
    actionUrl && actionText ? `${actionText}: ${actionUrl}` : "",
    "",
    "If you did not expect this email, you can ignore it.",
    "",
    "View this in your PropertyLink account:",
    frontendUrl,
    "",
    "This is an automated notification.",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    subject: normalizedSubject,
    text,
    html,
  };
}

// ==========================================
// NEW PROPERTY INQUIRY (dalali)
// ==========================================

export function newInquiryEmail(params?: {
  agentName?: string;
  customerName?: string;
  propertyTitle?: string;
  propertyId?: string;
  inquiryId?: string;
  message?: string;
}): EmailTemplate {
  const agentName = params?.agentName ?? "Dalali";
  const customerName = params?.customerName ?? "A customer";
  const propertyTitle = params?.propertyTitle ?? "a property";
  const message = params?.message ?? "";

  const subject = params?.propertyTitle
    ? `New property inquiry: ${propertyTitle}`
    : "New Property Inquiry";

  const frontendUrl = getFrontendUrl();
  const inquiryUrl = params?.inquiryId
    ? `${frontendUrl}/inquiries/${params.inquiryId}`
    : frontendUrl;

  return brandedLayout({
    subject,
    title: "New Property Inquiry",
    bodyHtml: [
      `<p>Hello ${escapeHtml(agentName)},</p>`,
      `<p>${escapeHtml(customerName)} has sent an inquiry about the property <strong>${escapeHtml(propertyTitle)}</strong>.</p>`,
      message ? `<p><strong>Message:</strong> ${escapeHtml(message)}</p>` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    bodyText: [
      `Hello ${agentName},`,
      "",
      `${customerName} has sent an inquiry about the property "${propertyTitle}".`,
      "",
      message ? "Message:\n" + message : "",
    ]
      .filter(Boolean)
      .join("\n"),
    actionUrl: inquiryUrl,
    actionText: "View Inquiry",
  });
}

// ==========================================
// INQUIRY REPLY (customer)
// ==========================================

export function inquiryReplyEmail(params?: {
  customerName?: string;
  agentName?: string;
  propertyTitle?: string;
  inquiryId?: string;
  reply?: string;
}): EmailTemplate {
  const customerName = params?.customerName ?? "A customer";
  const agentName = params?.agentName ?? "A dalali";
  const propertyTitle = params?.propertyTitle ?? "a property";
  const reply = params?.reply ?? "";

  const subject = params?.propertyTitle
    ? `Reply to your inquiry: ${propertyTitle}`
    : "Your Property Inquiry Has a Reply";

  const frontendUrl = getFrontendUrl();
  const inquiryUrl = params?.inquiryId
    ? `${frontendUrl}/inquiries/${params.inquiryId}`
    : frontendUrl;

  return brandedLayout({
    subject,
    title: "Agent Reply",
    bodyHtml: [
      `<p>Hello ${escapeHtml(customerName)},</p>`,
      `<p>${escapeHtml(agentName)} has replied to your inquiry about the property <strong>${escapeHtml(propertyTitle)}</strong>.</p>`,
      reply ? `<p><strong>Reply:</strong> ${escapeHtml(reply)}</p>` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    bodyText: [
      `Hello ${customerName},`,
      "",
      `${agentName} has replied to your inquiry about the property "${propertyTitle}".`,
      "",
      reply ? "Reply:\n" + reply : "",
    ]
      .filter(Boolean)
      .join("\n"),
    actionUrl: inquiryUrl,
    actionText: "View Reply",
  });
}

// ==========================================
// ACCOUNT SECURITY NOTIFICATION
// ==========================================

export function accountSecurityEmail(
  messageOrOptions:
    | string
    | {
        userName?: string;
        title?: string;
        message?: string;
        actionUrl?: string;
        actionText?: string;
      },
): EmailTemplate {
  let message: string;
  let userName: string;

  if (typeof messageOrOptions === "string") {
    message = messageOrOptions;
    userName = "User";
  } else {
    message = messageOrOptions.message ?? "";
    userName = messageOrOptions.userName ?? "User";
  }

  return brandedLayout({
    subject: "PropertyLink Account Security Notice",
    title: "Account Security Notice",
    bodyHtml: [
      `<p>Hello ${escapeHtml(userName)},</p>`,
      `<p>${escapeHtml(message)}</p>`,
    ].join("\n"),
    bodyText: `Hello ${userName},\n\n${message}\n`,
  });
}

// ==========================================
// GENERAL NOTIFICATION
// ==========================================

export function generalNotificationEmail(
  subject: string,
  message: string,
): EmailTemplate {
  return brandedLayout({
    subject: safeSubject(subject),
    title: "PropertyLink Notification",
    bodyHtml: `<p>${escapeHtml(message)}</p>`,
    bodyText: message,
  });
}

// ==========================================
// BACKWARDS-COMPATIBLE ALIAS
// ==========================================

export const inquiryNotificationEmail = newInquiryEmail;
