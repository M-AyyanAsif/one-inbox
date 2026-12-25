import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  answerDraftSchema,
  approveDraftSchema,
  createInboxMessageSchema,
  patchDraftSchema,
  reassignDraftSchema,
  rejectDraftSchema,
  type AnswerDraft,
  type ApproveDraft,
  type AuthUser,
  type CreateInboxMessage,
  type PatchDraft,
  type ReassignDraft,
  type RejectDraft,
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

  @Get('messages')
  async listMessages(@CurrentUser() user: AuthUser) {
    return this.inboxService.listMessages(user);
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

  @Patch('drafts/:id')
  async patchDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(patchDraftSchema)) body: PatchDraft,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.patchDraft(id, body, user);
  }

  @Post('drafts/:id/answer')
  @HttpCode(HttpStatus.OK)
  async answerDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(answerDraftSchema)) body: AnswerDraft,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.answerDraft(id, body, user);
  }

  @Post('drafts/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approveDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(approveDraftSchema)) body: ApproveDraft,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.approveDraft(id, body, user);
  }

  @Post('drafts/:id/reject')
  @HttpCode(HttpStatus.OK)
  async rejectDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(rejectDraftSchema)) body: RejectDraft,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.rejectDraft(id, body, user);
  }

  @Post('drafts/:id/reassign')
  @HttpCode(HttpStatus.OK)
  async reassignDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(reassignDraftSchema)) body: ReassignDraft,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.reassignDraft(id, body, user);
  }
}
