import type { APIRoute } from 'astro';
import { cmsConfig } from '../../lib/cms-config';

// JSON is valid YAML. Serve only through authenticated middleware.
export const prerender = false;
export const GET: APIRoute = () => new Response(JSON.stringify(cmsConfig, null, 2), {
  headers: { 'Content-Type': 'application/yaml; charset=utf-8' },
});
