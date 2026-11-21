// Imported first by main.ts, so `.env` is read before any module reads the environment.
import { loadEnvFile } from './platform/config/load-env-file';

loadEnvFile();
