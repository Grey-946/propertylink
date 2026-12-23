import { Module } from '@nestjs/common';
import { NidaController } from './nida.controller';
import { NidaService } from './nida.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [NidaController],
  providers: [NidaService],
  exports: [NidaService],
})
export class NidaModule {}
