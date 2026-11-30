import { Body, Controller, Delete, HttpCode, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsString, IsUUID, Length } from 'class-validator';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { AccountDeletionService } from '../application/account-deletion.service';

export class DeleteAccountDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'DELETE', description: 'The word DELETE, typed by the user' })
  @IsString()
  @Length(1, 20)
  confirm!: string;
}

export class AccountDeletedDto {
  @ApiProperty({ example: 1, description: 'Profiles written in the app, deleted entirely' })
  profiles_deleted!: number;
  @ApiProperty({
    example: 0,
    description: "Church Admin's people only this account opened: data deleted, person kept",
  })
  profiles_emptied!: number;
  @ApiProperty({ example: 1, description: 'Profiles another account still opens: link removed' })
  profiles_left!: number;
}

@ApiTags('auth')
@ApiBearerAuth()
@RequireScopes('profiles')
@NoTransaction()
@Controller('v1/account')
export class AccountController {
  constructor(private readonly deletion: AccountDeletionService) {}

  @Delete()
  @HttpCode(200)
  @ApiOperation({
    summary: '«احذف حسابي»: delete the account for good',
    description:
      'Deletes the account, its sessions, devices and requests, and the data of every profile ' +
      'no other account opens (a profile written in the app goes entirely; a Church Admin ' +
      'person stays in the church, empty). Final. The app then deletes its Firebase user. A ' +
      'Church Admin session is 403. Sending it again changes nothing.',
  })
  @ApiOkResponse({ type: AccountDeletedDto })
  async delete(
    @Req() req: AuthRequest,
    @Body() body: DeleteAccountDto,
  ): Promise<AccountDeletedDto> {
    const r = await this.deletion.deleteAccount(
      req.auth!.accountId,
      req.auth!.clientApp,
      body.confirm,
    );
    return {
      profiles_deleted: r.profilesDeleted,
      profiles_emptied: r.profilesEmptied,
      profiles_left: r.profilesLeft,
    };
  }
}
