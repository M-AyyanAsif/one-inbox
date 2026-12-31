import { Module } from '@nestjs/common';
import { McpController } from './mcp.controller';
import { McpRateLimitGuard, McpTokenGuard } from './mcp-token.guard';

@Module({
  controllers: [McpController],
  providers: [McpRateLimitGuard, McpTokenGuard],
})
export class McpModule {}
