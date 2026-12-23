import {
  Body,
  Controller,
  Get,
  Patch,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";

import { AuthGuard } from "@nestjs/passport";

import {
  IsBoolean,
} from "class-validator";

import {
  EmailPreferencesService,
} from "./email-preferences.service";

// ==========================================
// EMAIL PREFERENCES DTO
// ==========================================

class UpdateEmailPreferencesDto {
  @IsBoolean()
  emailUpdatesEnabled!: boolean;
}

// ==========================================
// AUTHENTICATED REQUEST
// ==========================================

interface AuthenticatedRequest {
  user: {
    id: string;
  };
}

// ==========================================
// EMAIL PREFERENCES CONTROLL
// ==========================================

@Controller("account/email-preferences")
@UseGuards(AuthGuard("jwt"))
export class EmailPreferencesController {
  constructor(
    private readonly preferences:
      EmailPreferencesService,
  ) {}

  // ==========================================
  // GET CURRENT EMAIL PREFERENCES
  // ==========================================

  @Get()
  getPreferences(
    @Req() request: AuthenticatedRequest,
  ) {
    return this.preferences.getPreferences(
      request.user.id,
    );
  }

  // ==========================================
  // UPDATE EMAIL PREFERENCES
  // ==========================================

  @Patch()
  updatePreferences(
    @Req() request: AuthenticatedRequest,

    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    body: UpdateEmailPreferencesDto,
  ) {
    return this.preferences.updatePreferences(
      request.user.id,
      body.emailUpdatesEnabled,
    );
  }
}
