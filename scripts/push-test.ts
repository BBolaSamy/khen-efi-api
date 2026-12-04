/**
 * Sends one real push, through the backend's own sender (pushFor + FcmTransport), to the
 * devices registered for a profile, so the whole path can be tried on a phone or emulator:
 * the message the backend builds, FCM, and the app showing it.
 *
 *   FCM_SERVICE_ACCOUNT_JSON='{...}' MIGRATION_DATABASE_URL=postgresql://... \
 *     npm run push:test -- [profile_id] [kind]
 *
 * With no profile_id it sends to the device seen last (with its profile, if it has one). kind is one of the
 * notification kinds (default encouragement); the text is a fixed Arabic sample. It prints
 * how many devices got it and which tokens FCM says are dead. No key or token is printed.
 */
import { PrismaClient } from '@prisma/client';
import { isKind } from '../src/modules/notifications/domain/kinds';
import { pushFor } from '../src/modules/notifications/domain/push';
import { FcmTransport } from '../src/modules/notifications/infra/push-transport';

const SAMPLES: Record<string, { title: string; body: string }> = {
  encouragement: { title: 'رسالة تشجيع', body: 'عاش! كمّل على نفس النشاط.' },
  tree_reminder: { title: 'شجرتك مستنية مية', body: 'علّم على حاجة النهارده عشان تشرب.' },
  medal: { title: 'وسام جديد', body: 'خدت وسام جديد، افتح أوسمتك.' },
  link: { title: 'اتربط البروفايل', body: 'خادمك وافق، البروفايل جاهز.' },
};

async function main(): Promise<void> {
  const json = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (!json) throw new Error('set FCM_SERVICE_ACCOUNT_JSON (makhdoum-staging service account)');
  const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('set MIGRATION_DATABASE_URL (or DATABASE_URL)');
  const [profileArg, kindArg = 'encouragement'] = process.argv.slice(2);
  if (!isKind(kindArg)) throw new Error(`unknown kind ${kindArg}`);

  const db = new PrismaClient({ datasourceUrl: url });
  try {
    // A profile's devices, or else the device seen last (with its profile when it has one).
    let profileId = profileArg;
    let devices: { push_token: string; platform: string }[];
    if (profileId) {
      devices = await db.$queryRaw<{ push_token: string; platform: string }[]>`
        select d.push_token, d.platform from device d
        join account_profile ap on ap.account_id = d.account_id
        where ap.profile_id = ${profileId}::uuid`;
      if (devices.length === 0) throw new Error(`no device for profile ${profileId}`);
    } else {
      const latest = await db.$queryRaw<
        { push_token: string; platform: string; profile_id: string | null }[]
      >`
        select d.push_token, d.platform,
          (select ap.profile_id::text from account_profile ap
            where ap.account_id = d.account_id limit 1) as profile_id
        from device d order by d.last_seen desc limit 1`;
      const device = latest[0];
      if (!device) throw new Error('no device is registered yet: open the app and sign in');
      profileId = device.profile_id ?? '00000000-0000-0000-0000-000000000000';
      devices = [device];
    }

    const sample = SAMPLES[kindArg] ?? { title: 'تجربة إشعار', body: `نوع: ${kindArg}` };
    const message = pushFor(profileId, kindArg, sample.title, sample.body);
    const { deadTokens } = await new FcmTransport(json).send(
      devices.map((d) => d.push_token),
      message,
    );
    const platforms = devices.map((d) => d.platform).join(', ');
    console.log(
      `sent "${kindArg}" for profile ${profileId} to ${devices.length} device(s): ${platforms}`,
    );
    console.log(
      deadTokens.length
        ? `FCM says ${deadTokens.length} token(s) are dead`
        : 'FCM accepted every token',
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
