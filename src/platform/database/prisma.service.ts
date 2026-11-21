import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../config/config';
import { ROLE_FACTS_SQL, RoleFacts, unsafeRoleReason } from './runtime-role';

/** The one PrismaClient of the service, connected as core_app. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ datasourceUrl: config.databaseUrl });
  }

  /**
   * Refuses to start when connected as a role that row-level security does not apply to.
   * If the database cannot be reached yet, the service starts and /health reports it.
   */
  async onModuleInit(): Promise<void> {
    let facts: RoleFacts | undefined;
    try {
      [facts] = await this.$queryRawUnsafe<RoleFacts[]>(ROLE_FACTS_SQL);
    } catch (error) {
      this.logger.warn(`database not reachable at startup: ${(error as Error).name}`);
      return;
    }
    const reason = facts ? unsafeRoleReason(facts) : 'could not read the current role';
    if (reason) {
      throw new Error(`Refusing to start: ${reason}. Use DATABASE_URL with core_app.`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
