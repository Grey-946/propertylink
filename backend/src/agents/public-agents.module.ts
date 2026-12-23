import { Module } from '@nestjs/common';

import { PublicAgentsController } from './public-agents.controller';
import { PublicAgentsService } from './public-agents.service';
import { VerificationModule } from '../verification/verification.module';

@Module({
  imports: [VerificationModule],
  controllers: [PublicAgentsController],
  providers: [PublicAgentsService],
})
export class PublicAgentsModule {}
