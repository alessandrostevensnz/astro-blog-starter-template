import type { APIRoute } from 'astro';
import content from '../../lib/private-admin/preview.css?raw';
export const prerender = false;
export const GET: APIRoute = () => new Response(content,{headers:{'Content-Type':'text/css; charset=utf-8','X-Content-Type-Options':'nosniff'}});
