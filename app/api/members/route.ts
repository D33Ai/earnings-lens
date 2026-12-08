import { handleApi } from '@/src/server/handlers';
import { applicationEnvironment } from '@/src/server/environment';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) { return handleApi(request, applicationEnvironment()); }
export async function POST(request: Request) { return handleApi(request, applicationEnvironment()); }
