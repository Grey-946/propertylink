// ==========================================
// PROPERTYLINK TANZANIA
// EMAIL TEMPLATE TESTS
// SPRINT 49 - STEP 12.17.4
// ==========================================

import {
  selectNotificationEmailTemplate,
} from "./notification-template-selector";

import {
  generalNotificationEmail,
  accountSecurityEmail,
} from "./email-templates";

describe(
  "PropertyLink Email Templates",
  () => {
    const originalFrontendUrl =
      process.env.FRONTEND_URL;

    const originalNodeEnv =
      process.env.NODE_ENV;

    // ======================================
    // TEST ENVIRONMENT SETUP
    // ======================================

    beforeEach(() => {
      process.env.FRONTEND_URL =
        "http://localhost:3001";

      process.env.NODE_ENV = "test";
    });

    // ======================================
    // RESTORE ENVIRONMENT VARIABLES
    // ======================================

    afterAll(() => {
      if (originalFrontendUrl === undefined) {
        delete process.env.FRONTEND_URL;
      } else {
        process.env.FRONTEND_URL =
          originalFrontendUrl;
      }

      if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV =
          originalNodeEnv;
      }
    });

    // ======================================
    // TEST 1: NEW PROPERTY INQUIRY
    // ======================================

    it(
      "creates a new inquiry email",
      () => {
        const template =
          selectNotificationEmailTemplate(
            "NEW_INQUIRY",
          );

        expect(template.subject).toBe(
          "New Property Inquiry",
        );

        expect(template.html).toContain(
          "PropertyLink",
        );

        expect(template.text).toContain(
          "Hello Dalali",
        );
      },
    );

    // ======================================
    // TEST 2: INQUIRY REPLY
    // ======================================

    it(
      "creates an inquiry reply email",
      () => {
        const template =
          selectNotificationEmailTemplate(
            "INQUIRY_REPLY",
          );

        expect(template.subject).toBe(
          "Your Property Inquiry Has a Reply",
        );

        expect(template.text).toContain(
          "replied",
        );
      },
    );

    // ======================================
    // TEST 3: ALTERNATIVE REPLY TYPE
    // ======================================

    it(
      "supports INQUIRY_REPLIED",
      () => {
        const template =
          selectNotificationEmailTemplate(
            "INQUIRY_REPLIED",
          );

        expect(template.subject).toBe(
          "Your Property Inquiry Has a Reply",
        );
      },
    );

    // ======================================
    // TEST 4: UNKNOWN NOTIFICATION
    // ======================================

    it(
      "uses a general template for unknown types",
      () => {
        const template =
          selectNotificationEmailTemplate(
            "OTHER_NOTIFICATION",
          );

        expect(template.subject).toBe(
          "New PropertyLink Notification",
        );
      },
    );

    // ======================================
    // TEST 5: HTML ESCAPING
    // ======================================

    it(
      "escapes untrusted HTML",
      () => {
        const template =
          generalNotificationEmail(
            "Test Notification",

            '<script>alert("test")</script>',
          );

        expect(template.html).not.toContain(
          "<script>",
        );

        expect(template.html).toContain(
          "&lt;script&gt;",
        );
      },
    );

    // ======================================
    // TEST 6: SUBJECT NORMALIZATION
    // ======================================

    it(
      "removes line breaks from subjects",
      () => {
        const template =
          generalNotificationEmail(
            "Hello\r\nPropertyLink",

            "Test message",
          );

        expect(template.subject).not.toMatch(
          /[\r\n]/,
        );
      },
    );

    // ======================================
    // TEST 7: TEXT ALTERNATIVE
    // ======================================

    it(
      "provides plain text content",
      () => {
        const template =
          selectNotificationEmailTemplate(
            "NEW_INQUIRY",
          );

        expect(
          template.text.length,
        ).toBeGreaterThan(0);

        expect(
          template.html.length,
        ).toBeGreaterThan(0);
      },
    );

    // ======================================
    // TEST 8: ACCOUNT SECURITY TEMPLATE
    // ======================================

    it(
      "creates an account security template",
      () => {
        const template =
          accountSecurityEmail(
            "Your account settings were updated.",
          );

        expect(template.subject).toBe(
          "PropertyLink Account Security Notice",
        );

        expect(template.text).toContain(
          "account settings were updated",
        );
      },
    );

    // ======================================
    // TEST 9: INVALID FRONTEND URL
    // ======================================

    it(
      "rejects unsupported frontend protocols",
      () => {
        process.env.FRONTEND_URL =
          "javascript:alert(1)";

        expect(() =>
          selectNotificationEmailTemplate(
            "NEW_INQUIRY",
          ),
        ).toThrow();
      },
    );

    // ======================================
    // TEST 10: PRODUCTION HTTPS
    // ======================================

    it(
      "requires HTTPS in production",
      () => {
        process.env.NODE_ENV =
          "production";

        process.env.FRONTEND_URL =
          "http://example.com";

        expect(() =>
          selectNotificationEmailTemplate(
            "NEW_INQUIRY",
          ),
        ).toThrow();
      },
    );
  },
);
