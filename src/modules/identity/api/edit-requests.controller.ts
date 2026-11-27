import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { EditRequestsService } from '../application/edit-requests.service';
import {
  AskEditDto,
  EditRequestDto,
  EditRequestListDto,
  toEditRequestDto,
  WithdrawEditDto,
} from './edit-requests.dto';

/** «اطلب تعديل بياناتك»: the person asks; the class servant decides in Church Admin. */
@ApiTags('profiles')
@ApiBearerAuth()
@RequireScopes('profiles')
@Controller('v1/profiles/:profileId/edit-requests')
export class EditRequestsController {
  constructor(private readonly edits: EditRequestsService) {}

  @Get()
  @ApiOkResponse({ type: EditRequestListDto })
  async list(@Param('profileId') profileId: string): Promise<EditRequestListDto> {
    return { items: (await this.edits.mine(profileId)).map(toEditRequestDto) };
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Ask the class servant to change the profile’s data',
    description:
      'Only the fields that differ are kept (422 when none does). One waiting request per ' +
      'profile: 409 while one waits. The servant is told in Church Admin.',
  })
  @ApiOkResponse({ type: EditRequestDto })
  async ask(
    @Req() req: AuthRequest,
    @Param('profileId') profileId: string,
    @Body() body: AskEditDto,
  ): Promise<EditRequestDto> {
    const row = await this.edits.ask(req.coreScope!.tenantId!, req.auth!.accountId, profileId, {
      opId: body.op_id,
      changes: body.changes,
      note: body.note,
    });
    return toEditRequestDto(row);
  }

  /** Withdraws a waiting request; a decided one is 409. */
  @Post(':requestId/withdraw')
  @HttpCode(200)
  @ApiOkResponse({ type: EditRequestDto })
  async withdraw(
    @Param('profileId') profileId: string,
    @Param('requestId') requestId: string,
    @Body() _body: WithdrawEditDto,
  ): Promise<EditRequestDto> {
    return toEditRequestDto(await this.edits.withdraw(profileId, requestId));
  }
}
