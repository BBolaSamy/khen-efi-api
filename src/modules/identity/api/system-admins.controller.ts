import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type { AuthRequest } from '../../../platform/auth/auth-request';
import { Public, RequireScopes } from '../../../platform/auth/decorators';
import { NoTransaction } from '../../../platform/database/transaction.interceptor';
import { SystemAdminsService } from '../application/system-admins.service';
import type { SystemAdminRow } from '../infra/system-admin.repository';
import { SessionTokensDto } from './auth.dto';
import { toTokensDto } from './auth.controller';

export class AdminSignInDto {
  @ApiProperty({ example: 'admin@example.org' })
  @IsString()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'the password', format: 'password' })
  @IsString()
  @MaxLength(200)
  password!: string;
}

export class AcceptInviteDto {
  @ApiProperty({ description: 'The token of the invite link' })
  @IsString()
  @MaxLength(200)
  token!: string;

  @ApiProperty({ description: '8 to 200 characters', format: 'password' })
  @IsString()
  @MaxLength(200)
  password!: string;
}

export class ChangePasswordDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ format: 'password' })
  @IsString()
  @MaxLength(200)
  current_password!: string;

  @ApiProperty({ description: '8 to 200 characters', format: 'password' })
  @IsString()
  @MaxLength(200)
  new_password!: string;
}

export class CreateInviteDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ example: 'helper@example.org' })
  @IsString()
  @MaxLength(254)
  email!: string;

  @ApiPropertyOptional({ enum: ['admin', 'owner'], default: 'admin' })
  @IsOptional()
  @IsIn(['admin', 'owner'])
  role?: 'admin' | 'owner';
}

export class SetAdminStateDto {
  @ApiProperty({ description: 'Client-made UUID' })
  @IsUUID()
  op_id!: string;

  @ApiProperty({ enum: ['active', 'disabled'] })
  @IsIn(['active', 'disabled'])
  state!: 'active' | 'disabled';
}

export class SystemAdminMeDto {
  @ApiProperty() account_id!: string;
  @ApiProperty({ example: 'admin@example.org' }) email!: string;
  @ApiProperty({ enum: ['owner', 'admin'] }) role!: string;
}

export class SystemAdminDto {
  @ApiProperty() account_id!: string;
  @ApiProperty({ example: 'admin@example.org' }) email!: string;
  @ApiProperty({ enum: ['owner', 'admin'] }) role!: string;
  @ApiProperty({ enum: ['active', 'disabled'] }) state!: string;
  @ApiProperty({ nullable: true, type: String }) last_sign_in_at!: string | null;
  @ApiProperty() created_at!: string;
}

export class PendingInviteDto {
  @ApiProperty() id!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ['owner', 'admin'] }) role!: string;
  @ApiProperty() expires_at!: string;
}

export class SystemAdminsDto {
  @ApiProperty({ type: [SystemAdminDto] }) items!: SystemAdminDto[];
  @ApiProperty({ type: [PendingInviteDto], description: 'Pending invites; empty for an admin' })
  invites!: PendingInviteDto[];
}

export class IssuedInviteDto {
  @ApiProperty() id!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ['owner', 'admin'] }) role!: string;
  @ApiProperty({
    description: 'Shown once: the dashboard makes the link from it. Only its hash is kept',
  })
  token!: string;
  @ApiProperty() expires_at!: string;
}

function adminDto(r: SystemAdminRow): SystemAdminDto {
  return {
    account_id: r.accountId,
    email: r.email,
    role: r.role,
    state: r.active ? 'active' : 'disabled',
    last_sign_in_at: r.lastSignInAt?.toISOString() ?? null,
    created_at: r.createdAt.toISOString(),
  };
}

/**
 * The dashboard's own users (S-106): system admins with an email and a password, apart from
 * Church Admin. Their sessions are core-admin's (scope admin), renewed and ended at /v1/auth.
 */
@ApiTags('admin')
@NoTransaction()
@Controller('v1/admin')
export class SystemAdminsController {
  constructor(private readonly admins: SystemAdminsService) {}

  /** Email and password in, a Core session out. Five wrong passwords in a row lock the email. */
  @Public()
  @Post('auth/sign-in')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionTokensDto })
  async signIn(@Body() body: AdminSignInDto, @Ip() ip: string): Promise<SessionTokensDto> {
    return toTokensDto(await this.admins.signIn(body.email, body.password, ip));
  }

  /** The invited person chooses a password and is signed in. An invite works once. */
  @Public()
  @Post('auth/accept-invite')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionTokensDto })
  async accept(@Body() body: AcceptInviteDto): Promise<SessionTokensDto> {
    return toTokensDto(await this.admins.acceptInvite(body.token, body.password));
  }

  @ApiBearerAuth()
  @RequireScopes('admin')
  @Get('me')
  @ApiOkResponse({ type: SystemAdminMeDto })
  async me(@Req() req: AuthRequest): Promise<SystemAdminMeDto> {
    const me = await this.admins.me(req.auth!.accountId);
    return { account_id: me.accountId, email: me.email, role: me.role };
  }

  /** Every session of the account ends; the answer is the new one. */
  @ApiBearerAuth()
  @RequireScopes('admin')
  @Put('me/password')
  @ApiOkResponse({ type: SessionTokensDto })
  async changePassword(
    @Req() req: AuthRequest,
    @Body() body: ChangePasswordDto,
  ): Promise<SessionTokensDto> {
    return toTokensDto(
      await this.admins.changePassword(
        req.auth!.accountId,
        body.current_password,
        body.new_password,
      ),
    );
  }

  @ApiBearerAuth()
  @RequireScopes('admin')
  @Get('admins')
  @ApiOkResponse({ type: SystemAdminsDto })
  async list(@Req() req: AuthRequest): Promise<SystemAdminsDto> {
    const { admins, invites } = await this.admins.list(req.auth!.accountId);
    return {
      items: admins.map(adminDto),
      invites: invites.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        expires_at: i.expiresAt.toISOString(),
      })),
    };
  }

  /** An owner only. The token is in this answer only; the link lasts 7 days and works once. */
  @ApiBearerAuth()
  @RequireScopes('admin')
  @Post('invites')
  @ApiCreatedResponse({ type: IssuedInviteDto })
  async invite(@Req() req: AuthRequest, @Body() body: CreateInviteDto): Promise<IssuedInviteDto> {
    const i = await this.admins.invite(req.auth!.accountId, {
      email: body.email,
      role: body.role,
      opId: body.op_id,
    });
    return {
      id: i.id,
      email: i.email,
      role: i.role,
      token: i.token,
      expires_at: i.expiresAt.toISOString(),
    };
  }

  @ApiBearerAuth()
  @RequireScopes('admin')
  @Delete('invites/:inviteId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async revokeInvite(
    @Req() req: AuthRequest,
    @Param('inviteId', new ParseUUIDPipe()) inviteId: string,
  ): Promise<void> {
    await this.admins.revokeInvite(req.auth!.accountId, inviteId);
  }

  /** An owner disables or enables another admin; never himself. */
  @ApiBearerAuth()
  @RequireScopes('admin')
  @Put('admins/:accountId/state')
  @ApiOkResponse({ type: SystemAdminDto })
  async setState(
    @Req() req: AuthRequest,
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() body: SetAdminStateDto,
  ): Promise<SystemAdminDto> {
    return adminDto(await this.admins.setState(req.auth!.accountId, accountId, body.state));
  }
}
