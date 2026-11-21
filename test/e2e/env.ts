// Same databases and emulator as the integration tests, but the outbox worker runs, as on
// a server, so events are delivered for real.
import '../int/env';

process.env.OUTBOX_WORKER = 'on';
process.env.OUTBOX_INTERVAL_MS = '200';
