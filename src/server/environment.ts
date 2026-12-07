import { env } from 'cloudflare:workers';
import type { AppEnvironment } from './config.ts';

export function applicationEnvironment(): AppEnvironment { return env as AppEnvironment; }
