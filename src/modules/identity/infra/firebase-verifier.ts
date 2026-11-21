import { Injectable } from '@nestjs/common';
import { App, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface VerifiedIdentity {
  uid: string;
}

/**
 * Verifies Firebase ID tokens against one Firebase project. Each project gets its own
 * firebase-admin app, so a token is only ever checked against the client app's project.
 * With FIREBASE_AUTH_EMULATOR_HOST set (never in production), Auth Emulator tokens are
 * accepted: firebase-admin skips the signature and still checks audience, issuer and expiry.
 */
@Injectable()
export class FirebaseVerifier {
  async verify(idToken: string, projectId: string): Promise<VerifiedIdentity> {
    const decoded = await getAuth(this.appFor(projectId)).verifyIdToken(idToken);
    return { uid: decoded.uid };
  }

  private appFor(projectId: string): App {
    const name = `core-${projectId}`;
    return getApps().find((a) => a.name === name) ?? initializeApp({ projectId }, name);
  }
}
