import { Injectable } from '@nestjs/common';
import { Db } from '../database/db';

export interface ClientAppRecord {
  key: string;
  name: string;
  firebaseProjectId: string;
  scopes: string[];
  accountCreation: 'on_first_sign_in' | 'provisioned';
}

/** Registered client apps (platform table client_app). */
@Injectable()
export class ClientApps {
  constructor(private readonly db: Db) {}

  async find(key: string): Promise<ClientAppRecord | null> {
    const row = await this.db.client.clientApp.findUnique({ where: { key } });
    if (!row) return null;
    return {
      key: row.key,
      name: row.name,
      firebaseProjectId: row.firebaseProjectId,
      scopes: row.scopes,
      accountCreation: row.accountCreation as ClientAppRecord['accountCreation'],
    };
  }
}
