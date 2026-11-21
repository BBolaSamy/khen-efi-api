import { Injectable } from '@nestjs/common';

/**
 * Repositories read and write THIS module's tables only. The example has no table,
 * so it returns a constant; a real repository uses the request transaction.
 */
@Injectable()
export class ExampleRepository {
  defaultName(): Promise<string> {
    return Promise.resolve('');
  }
}
