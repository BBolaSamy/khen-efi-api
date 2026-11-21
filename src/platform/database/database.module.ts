import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Db } from './db';
import { PrismaService } from './prisma.service';
import { SystemWork } from './system-work';
import { TransactionInterceptor } from './transaction.interceptor';
import { UnitOfWork } from './unit-of-work';

@Global()
@Module({
  providers: [
    PrismaService,
    UnitOfWork,
    Db,
    SystemWork,
    { provide: APP_INTERCEPTOR, useClass: TransactionInterceptor },
  ],
  exports: [PrismaService, UnitOfWork, Db, SystemWork],
})
export class DatabaseModule {}
