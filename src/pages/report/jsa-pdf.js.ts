import type { APIRoute } from 'astro';
import content from '../../lib/private-report/jsa-pdf.js?raw';
export const prerender = false;
export const GET: APIRoute = () => new Response(content,{headers:{'Content-Type':'application/javascript; charset=utf-8','X-Content-Type-Options':'nosniff'}});
