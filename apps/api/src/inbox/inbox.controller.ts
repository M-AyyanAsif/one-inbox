import {
  BadRequestException,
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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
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
import type { Response } from 'express';
import { CurrentUser } from '../auth/auth.decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { InboxService } from './inbox.service';
import { MAX_MEDIA_BYTES } from './media-type';

interface UploadedMediaFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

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

  @Post('media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_MEDIA_BYTES },
    }),
  )
  async uploadMedia(
    @UploadedFile() file: UploadedMediaFile | undefined,
    @Body() body: { sender?: unknown; caption?: unknown },
    @CurrentUser() user: AuthUser,
  ) {
    if (body.sender !== undefined && typeof body.sender !== 'string') {
      throw new BadRequestException('sender must be a string');
    }
    if (body.caption !== undefined && typeof body.caption !== 'string') {
      throw new BadRequestException('caption must be a string');
    }
    return this.inboxService.createMediaMessageAndDrafts(
      file,
      { sender: body.sender, caption: body.caption },
      user,
    );
  }

  @Post('messages/:id/retry')
  @HttpCode(HttpStatus.OK)
  async retryMessage(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
  ) {
    return this.inboxService.retryMessage(id, user);
  }

  @Get('messages/:id/media')
  async getMessageMedia(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const { buffer, mimeType } = await this.inboxService.getMessageMedia(
      id,
      user,
    );
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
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
