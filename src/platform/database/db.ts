import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestContext } from '../context/request-context';

/** Repositories inject Db and use `db.client`: the transaction of the current unit of work. */
@Injectable()
export class Db {
  get client(): Prisma.TransactionClient {
    const tx = RequestContext.current()?.tx;
    if (!tx) throw new Error('No unit of work: database access must run inside one');
    return tx;
  }
}
