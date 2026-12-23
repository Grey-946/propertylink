import { Injectable } from '@nestjs/common';

import twilio from 'twilio';

import { normalizeTanzaniaPhone } from './phone.utils';

@Injectable()
export class SmsService {
  async sendSms(phone: string, message: string) {
    const formattedPhone = normalizeTanzaniaPhone(phone);

    if (!formattedPhone) {
      throw new Error('Invalid Tanzania mobile phone number');
    }

    if (process.env.SMS_DELIVERY_ENABLED !== 'true') {
      throw new Error('SMS delivery is disabled');
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const senderId = process.env.TWILIO_SENDER_ID;

    if (!accountSid || !authToken || !senderId) {
      throw new Error('Missing Twilio configuration');
    }

    const client = twilio(accountSid, authToken);

    const result = await client.messages.create({
      body: message,
      from: senderId,
      to: formattedPhone,
    });

    return {
      providerMessageId: result.sid,
    };
  }
}