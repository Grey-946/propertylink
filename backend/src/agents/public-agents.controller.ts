import {
  Controller,
  Get,
  Param,
} from '@nestjs/common';

import { PublicAgentsService } from './public-agents.service';

@Controller('public/agents')
export class PublicAgentsController {
  constructor(private readonly agentsService: PublicAgentsService) {}

  @Get()
  findAll() {
    return this.agentsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.agentsService.findOne(id);
  }

  @Get(':id/properties')
  findAgentProperties(@Param('id') id: string) {
    return this.agentsService.findAgentProperties(id);
  }
}
