import {
  Controller,
  Get,
  Inject,
  Param,
  ParseIntPipe,
} from '@nestjs/common';
import type { AuthUser } from '@one-inbox/shared';
import { CurrentUser } from '../auth/auth.decorators';
import { RecordsService } from './records.service';

@Controller('records')
export class RecordsController {
  constructor(
    @Inject(RecordsService) private readonly recordsService: RecordsService,
  ) {}

  @Get()
  async listRecords(@CurrentUser() user: AuthUser) {
    return this.recordsService.listRecords(user);
  }

  @Get(':id')
  async getRecord(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
  ) {
    return this.recordsService.getRecordById(id, user);
  }
}
