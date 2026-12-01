import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { Prisma } from '@prisma/client';
import { ClientAppRecord, ClientApps } from '../../../platform/auth/client-apps';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import { AccountRepository } from '../infra/account.repository';
import { FirebaseVerifier } from '../infra/firebase-verifier';
import { SessionService, SessionTokens } from './session.service';

const MINUTE = 60_000;

/** Sign-in: a Firebase ID token from a client app's own project becomes a Core session. */
@Injectable()
export class ExchangeService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly clientApps: ClientApps,
    private readonly firebase: FirebaseVerifier,
    private readonly accounts: AccountRepository,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** A refresh, limited per IP (S-076); the token itself is single-use. */
  limitRefresh(ip: string): void {
    this.limiter.consume(
      `refresh:ip:${ip}`,
      this.config.rateLimits.refresh_per_ip_per_minute,
      MINUTE,
    );
  }

  async exchange(idToken: string, clientAppKey: string, ip: string): Promise<SessionTokens> {
    this.limiter.consume(
      `exchange:ip:${ip}`,
      this.config.rateLimits.exchange_per_ip_per_minute,
      MINUTE,
    );

    const app = await this.uow.run({}, () => this.clientApps.find(clientAppKey));
    if (!app) {
      throw new CoreError('validation_failed', 'Unknown client app', {
        fields: [{ field: 'client_app', problems: ['client_app is not registered'] }],
      });
    }

    // The dashboard's users have their own password (S-106): no Firebase token opens it.
    if (app.signIn === 'password') {
      throw new CoreError(
        'forbidden',
        'This app signs in with its own email and password: POST /v1/admin/auth/sign-in',
      );
    }

    // Verified outside any transaction: it may fetch Google's public keys.
    let uid: string;
    try {
      ({ uid } = await this.firebase.verify(idToken, app.firebaseProjectId));
    } catch {
      throw new CoreError('unauthenticated', 'The Firebase token is not valid for this app');
    }
    this.limiter.consume(
      `exchange:uid:${app.firebaseProjectId}:${uid}`,
      this.config.rateLimits.exchange_per_identity_per_minute,
      MINUTE,
    );

    const provider = `firebase:${app.firebaseProjectId}`;
    try {
      return await this.uow.run({}, () => this.signIn(app, provider, uid));
    } catch (error) {
      // Two first sign-ins at once: the other one created the account. Find it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.uow.run({}, () => this.signIn(app, provider, uid));
      }
      throw error;
    }
  }

  private async signIn(
    app: ClientAppRecord,
    provider: string,
    uid: string,
  ): Promise<SessionTokens> {
    let account = await this.accounts.findByIdentity(provider, uid);
    if (!account) {
      // Church Admin users exist only once the sync has provisioned them.
      if (app.accountCreation === 'provisioned') throw new CoreError('user_not_provisioned');
      account = await this.accounts.createWithIdentity(provider, uid);
    }
    if (!account.active) throw new CoreError('unauthenticated', 'This account is disabled');
    return this.sessions.issue(account.id, app.key);
  }
}
