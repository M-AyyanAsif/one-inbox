import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import {
  createInboxMessageSchema,
  type AuthUser,
  type CreateInboxMessage,
} from '@one-inbox/shared';
import { CurrentUser } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { InboxService } from './inbox.service';

@Controller('inbox')
export class InboxController {
  constructor(@Inject(InboxService) private readonly inboxService: InboxService) {}

  @Post('messages')
  async createMessage(
    @Body(new ZodValidationPipe(createInboxMessageSchema))
    body: CreateInboxMessage,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.createMessageAndDrafts(body, user);
  }

  @Get('drafts')
  async listDrafts(@CurrentUser() user: AuthUser) {
    return this.inboxService.listDrafts(user);
  }

  @Get('drafts/:id')
  async getDraft(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.getDraftById(id, user);
  }
}
