import { Injectable } from '@nestjs/common';
import { Db } from '../database/db';

export interface ClientAppRecord {
  key: string;
  name: string;
  firebaseProjectId: string;
  scopes: string[];
  accountCreation: 'on_first_sign_in' | 'provisioned';
  /** How its users sign in (S-106): a Firebase token, or the dashboard's own password. */
  signIn: 'firebase' | 'password';
}

/** A client app that receives events (S-079). */
export interface WebhookTarget {
  key: string;
  url: string;
  secret: string;
  events: string[];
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
      signIn: row.signIn as ClientAppRecord['signIn'],
    };
  }

  /** Client apps that asked for this event type, with where and how to send it. */
  async subscribedTo(eventType: string): Promise<WebhookTarget[]> {
    const rows = await this.db.client.clientApp.findMany({
      where: { webhookUrl: { not: null }, webhookEvents: { has: eventType } },
      orderBy: { key: 'asc' },
    });
    return rows.map((r) => ({
      key: r.key,
      url: r.webhookUrl!,
      secret: r.webhookSecret!,
      events: r.webhookEvents,
    }));
  }

  async webhookOf(key: string): Promise<WebhookTarget | null> {
    const r = await this.db.client.clientApp.findUnique({ where: { key } });
    return r?.webhookUrl && r.webhookSecret
      ? { key: r.key, url: r.webhookUrl, secret: r.webhookSecret, events: r.webhookEvents }
      : null;
  }
}
