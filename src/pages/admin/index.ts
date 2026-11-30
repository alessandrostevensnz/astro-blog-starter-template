import type { APIRoute } from 'astro';
import html from '../../lib/private-admin/index.html?raw';
export const prerender = false;
export const GET: APIRoute = () => new Response(html, {headers:{'Content-Type':'text/html; charset=utf-8'}});
