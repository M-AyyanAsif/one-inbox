import { Module } from '@nestjs/common';
import { AgentService } from '../agent/agent.service';
import { InboxController } from './inbox.controller';
import { InboxService } from './inbox.service';

@Module({
  controllers: [InboxController],
  providers: [AgentService, InboxService],
})
export class InboxModule {}
